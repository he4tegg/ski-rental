import { expect, it } from 'vitest';
import { doCsv } from './raporty';

it('CSV: średniki, cudzysłowy w polach ze średnikiem, sekcje', () => {
  const csv = doCsv({ A: [{ x: 1, y: 'a;b' }], B: [] });
  expect(csv).toBe('﻿A\nx;y\n1;"a;b"\n\nB\nbrak danych');
});
