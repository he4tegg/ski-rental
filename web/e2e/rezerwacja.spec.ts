import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const HASLO = process.env.SEED_HASLO ?? 'Haslo123!';
const dzis = new Date().toISOString().slice(0, 10);

async function zaloguj(page: Page, email: string) {
  await page.addInitScript(() => localStorage.setItem('jezyk', 'pl'));
  await page.goto('/logowanie');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Hasło').fill(HASLO);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
}

// Proces P1 od wyboru sprzętu do wydania: rezerwacja → płatność (Stripe w trybie testowym, jeśli włączony) → wydanie przez pracownika.
test('rezerwacja sprzętu, płatność i wydanie', async ({ browser }) => {
  const klient = await (await browser.newContext()).newPage();
  await zaloguj(klient, 'klient@npi.local');
  await klient.goto(`/?od=${dzis}&do=${dzis}`);
  await klient.getByRole('link', { name: /Oakley Line Miner/ }).click();
  await klient.getByRole('button', { name: 'Dodaj do koszyka' }).click();
  await klient.getByRole('link', { name: /Przejdź do koszyka/ }).click();
  await klient.getByRole('button', { name: /^Zarezerwuj/ }).click();

  await klient.waitForURL(/checkout\.stripe\.com|\/rezerwacje/);
  if (klient.url().includes('stripe.com')) {
    // Karta testowa Stripe; webhook musi docierać do API (lokalnie: stripe listen).
    await klient.getByLabel(/Card number|Numer karty/i).fill('4242424242424242');
    await klient.getByLabel(/Expiration|Data ważności/i).fill('12 / 34');
    await klient.getByLabel(/CVC/i).fill('123');
    await klient.getByLabel(/Cardholder|Imię i nazwisko/i).fill('Karol Klient');
    await klient.getByTestId('hosted-payment-submit-button').click();
    await klient.waitForURL(/platnosc=ok/, { timeout: 60_000 });
    await expect(async () => {
      await klient.reload();
      await expect(klient.getByText('Opłacona').first()).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
  } else {
    await expect(klient.getByText(/Rezerwacja R-\d+ utworzona/)).toBeVisible();
  }
  const dzisPl = new Date().toLocaleDateString('pl-PL');
  const karta = klient.locator('.karta').filter({ hasText: 'Oakley Line Miner' }).filter({ hasText: `${dzisPl} – ${dzisPl}` }).filter({ hasText: /Zarezerwowana|Opłacona/ });
  const kod = (await karta.first().locator('.font-semibold').first().textContent())!;

  const pracownik = await (await browser.newContext()).newPage();
  await zaloguj(pracownik, 'pracownik@npi.local');
  await pracownik.goto('/pracownik');
  await pracownik.getByPlaceholder(/Kod/).fill(kod);
  await pracownik.getByRole('button', { name: 'Szukaj' }).click();
  await pracownik.getByRole('cell', { name: kod }).click();
  await pracownik.locator('select').first().selectOption({ index: 1 });
  await pracownik.getByRole('button', { name: 'Wydaj sprzęt' }).click();
  await expect(pracownik.getByRole('heading', { name: new RegExp(`${kod} · Wydana`) })).toBeVisible();
});

// WCAG 2.1 AA: automatyczne sprawdzenie głównych stron (axe). Nie zastępuje ręcznego testu klawiaturą i czytnikiem ekranu.
for (const strona of ['/', '/instruktorzy', '/baza-wiedzy', '/logowanie', '/rejestracja']) {
  test(`dostępność ${strona}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('jezyk', 'pl'));
    await page.goto(strona);
    await page.waitForLoadState('networkidle');
    const wynik = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(wynik.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  });
}
