// Wdrożenie w Azure: Container Apps (web, api) w sieci prywatnej, mała maszyna wirtualna z PostgreSQL + pgvector i Redis,
// Azure OpenAI (embeddingi), Key Vault na sekrety, ACR na obrazy, Application Insights. Uruchamiane przez infra/wdroz.sh.
// Dlaczego VM zamiast Azure Database for PostgreSQL: subskrypcja Azure for Students nie dostała serwera B1ms/B2s w żadnym
// dozwolonym regionie (2026-12-01: brak mocy w Sweden Central, SkuNotAvailable w Szwajcarii i Austrii, blokada w Niemczech i Norwegii).
targetScope = 'resourceGroup'

param location string = resourceGroup().location
@description('Tag obrazów npi-api i npi-web w ACR; pusty = obraz zastępczy przy pierwszym wdrożeniu, zanim obrazy powstaną')
param tag string = ''
@secure()
param hasloBazy string
@secure()
param jwtSecret string
@secure()
param anthropicApiKey string = ''
param llmModel string = 'claude-opus-5-5'
@description('Próg podobieństwa dla text-embedding-3-small: pytania z bazy 0,52–0,81, spoza tematu 0,12–0,45 (pomiar 2026-12-01)')
param progPodobienstwa string = '0.48'
@secure()
param stripeSecretKey string = ''
@secure()
param stripeWebhookSecret string = ''
param smtpUser string = ''
@secure()
param smtpPass string = ''
@description('Klucz publiczny SSH do maszyny z bazą (port 22 i tak jest zamknięty; dostęp awaryjny przez az vm run-command)')
param kluczSsh string
@description('Rozmiar maszyny z bazą; B2ats_v2 w Sweden Central nie miał mocy (2026-12-01), B2ts_v2 to odpowiednik Intel')
param rozmiarBazy string = 'Standard_B2ts_v2'
@description('false, gdy konto Azure OpenAI już istnieje (ustawia wdroz.sh)')
param noweOpenAI bool = true

var uniq = uniqueString(resourceGroup().id)
var obrazZastepczy = 'mcr.microsoft.com/k8se/quickstart:latest'

resource logi 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'npi-logi'
  location: location
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30 }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'npi-insights'
  location: location
  kind: 'web'
  properties: { Application_Type: 'web', WorkspaceResourceId: logi.id }
}

resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'npiacr${uniq}'
  location: location
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

// Tożsamość aplikacji: pobiera obrazy z ACR i czyta sekrety z Key Vault, bez haseł w konfiguracji.
resource tozsamosc 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'npi-aplikacje'
  location: location
}

resource acrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, tozsamosc.id, 'AcrPull')
  scope: acr
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
    principalId: tozsamosc.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource sejf 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'npikv${uniq}'
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

resource sejfOdczyt 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(sejf.id, tozsamosc.id, 'KeyVaultSecretsUser')
  scope: sejf
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
    principalId: tozsamosc.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// Sieć prywatna: Container Apps i maszyna z bazą rozmawiają tylko wewnątrz niej.
resource siec 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: 'npi-siec'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['10.0.0.0/16'] }
    subnets: [
      { name: 'aplikacje', properties: { addressPrefix: '10.0.0.0/23', delegations: [{ name: 'aca', properties: { serviceName: 'Microsoft.App/environments' } }] } }
      { name: 'baza', properties: { addressPrefix: '10.0.2.0/24', networkSecurityGroup: { id: zaporaBazy.id } } }
    ]
  }
}

// Do bazy i Redis tylko z podsieci aplikacji; z internetu nic (także SSH).
resource zaporaBazy 'Microsoft.Network/networkSecurityGroups@2024-05-01' = {
  name: 'npi-zapora-bazy'
  location: location
  properties: {
    securityRules: [
      { name: 'aplikacje', properties: { priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: '10.0.0.0/23', sourcePortRange: '*', destinationAddressPrefix: '*', destinationPortRanges: ['5432', '6379'] } }
      { name: 'reszta', properties: { priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', sourceAddressPrefix: 'Internet', sourcePortRange: '*', destinationAddressPrefix: '*', destinationPortRange: '*' } }
    ]
  }
}

// Publiczny adres tylko dla ruchu wychodzącego (pobranie obrazów Dockera); przychodzący blokuje zapora.
resource ipBazy 'Microsoft.Network/publicIPAddresses@2024-05-01' = {
  name: 'npi-baza-ip'
  location: location
  sku: { name: 'Standard' }
  properties: { publicIPAllocationMethod: 'Static' }
}

var ipPrywatneBazy = '10.0.2.4'
resource kartaBazy 'Microsoft.Network/networkInterfaces@2024-05-01' = {
  name: 'npi-baza-nic'
  location: location
  properties: {
    ipConfigurations: [{ name: 'ip', properties: { subnet: { id: siec.properties.subnets[1].id }, privateIPAllocationMethod: 'Static', privateIPAddress: ipPrywatneBazy, publicIPAddress: { id: ipBazy.id } } }]
  }
}

// shortcut: hasło bazy trafia do cloud-init (widoczne dla osób z dostępem do grupy zasobów); przy produkcji: pobieranie z Key Vault przez tożsamość maszyny.
var cloudInit = '''#cloud-config
package_update: true
packages: [docker.io]
runcmd:
  - systemctl enable --now docker
  - mkdir -p /srv/postgres /srv/redis
  - docker run -d --name postgres --restart always -p 5432:5432 -e POSTGRES_DB=wypozyczalnia -e POSTGRES_USER=npi -e POSTGRES_PASSWORD=HASLO_BAZY -v /srv/postgres:/var/lib/postgresql/data pgvector/pgvector:pg16
  - docker run -d --name redis --restart always -p 6379:6379 -v /srv/redis:/data redis:7-alpine redis-server --appendonly yes
'''

// PostgreSQL 16 + pgvector i Redis (z zapisem na dysk, więc przypomnienia przetrwają restart) na małej maszynie (2 vCPU, 1 GB).
resource maszynaBazy 'Microsoft.Compute/virtualMachines@2024-07-01' = {
  name: 'npi-baza'
  location: location
  properties: {
    hardwareProfile: { vmSize: rozmiarBazy }
    storageProfile: {
      imageReference: { publisher: 'Canonical', offer: 'ubuntu-24_04-lts', sku: 'server', version: 'latest' }
      osDisk: { createOption: 'FromImage', diskSizeGB: 32, managedDisk: { storageAccountType: 'StandardSSD_LRS' }, deleteOption: 'Detach' }
    }
    osProfile: {
      computerName: 'npi-baza'
      adminUsername: 'npi'
      customData: base64(replace(cloudInit, 'HASLO_BAZY', hasloBazy))
      linuxConfiguration: { disablePasswordAuthentication: true, ssh: { publicKeys: [{ path: '/home/npi/.ssh/authorized_keys', keyData: kluczSsh }] } }
    }
    networkProfile: { networkInterfaces: [{ id: kartaBazy.id }] }
  }
}

// Konto tworzone tylko raz: ponowne nadpisanie istniejącego kończyło się konfliktem (RequestConflict) w trakcie aktualizacji modelu.
resource openaiNowe 'Microsoft.CognitiveServices/accounts@2024-10-01' = if (noweOpenAI) {
  name: 'npi-oai-${uniq}'
  location: location
  kind: 'OpenAI'
  sku: { name: 'S0' }
  properties: { customSubDomainName: 'npi-oai-${uniq}', publicNetworkAccess: 'Enabled' }
}

// DataZoneStandard: przetwarzanie w strefie danych UE (RODO).
resource embeddingi 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (noweOpenAI) {
  parent: openaiNowe
  name: 'text-embedding-3-small'
  sku: { name: 'DataZoneStandard', capacity: 50 }
  properties: { model: { format: 'OpenAI', name: 'text-embedding-3-small', version: '1' } }
}

var openaiId = resourceId('Microsoft.CognitiveServices/accounts', 'npi-oai-${uniq}')

var sekrety = {
  'database-url': 'postgresql://npi:${uriComponent(hasloBazy)}@${ipPrywatneBazy}:5432/wypozyczalnia'
  'jwt-secret': jwtSecret
  'anthropic-api-key': empty(anthropicApiKey) ? '-' : anthropicApiKey
  'azure-openai-key': listKeys(openaiId, '2024-10-01').key1
  'stripe-secret-key': empty(stripeSecretKey) ? '-' : stripeSecretKey
  'stripe-webhook-secret': empty(stripeWebhookSecret) ? '-' : stripeWebhookSecret
  'smtp-pass': empty(smtpPass) ? '-' : smtpPass
}

var nazwySekretow = ['database-url', 'jwt-secret', 'anthropic-api-key', 'azure-openai-key', 'stripe-secret-key', 'stripe-webhook-secret', 'smtp-pass']

resource wpisy 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = [for n in nazwySekretow: {
  parent: sejf
  dependsOn: [embeddingi]
  name: n
  properties: { value: sekrety[n] }
}]

resource srodowisko 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'npi-srodowisko'
  location: location
  properties: {
    appLogsConfiguration: { destination: 'log-analytics', logAnalyticsConfiguration: { customerId: logi.properties.customerId, sharedKey: logi.listKeys().primarySharedKey } }
    vnetConfiguration: { infrastructureSubnetId: siec.properties.subnets[0].id, internal: false }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
  }
}

var webUrl = 'https://web.${srodowisko.properties.defaultDomain}'

// Sekrety z Key Vault: puste wartości ('-') zamieniamy w aplikacji na brak (funkcja wyłączona).
var sekretAplikacji = [for n in nazwySekretow: { name: n, keyVaultUrl: 'https://${sejf.name}${environment().suffixes.keyvaultDns}/secrets/${n}', identity: tozsamosc.id }]

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'api'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${tozsamosc.id}': {} } }
  dependsOn: [acrPull, sejfOdczyt, wpisy, maszynaBazy]
  properties: {
    managedEnvironmentId: srodowisko.id
    configuration: {
      // Wewnętrzne: ruch z internetu (także webhook Stripe) przechodzi przez nginx w aplikacji web.
      ingress: { external: false, targetPort: 3000 }
      registries: empty(tag) ? [] : [{ server: acr.properties.loginServer, identity: tozsamosc.id }]
      secrets: sekretAplikacji
    }
    template: {
      containers: [
        {
          name: 'api'
          image: empty(tag) ? obrazZastepczy : '${acr.properties.loginServer}/npi-api:${tag}'
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
            { name: 'ANTHROPIC_API_KEY', secretRef: 'anthropic-api-key' }
            { name: 'AZURE_OPENAI_KEY', secretRef: 'azure-openai-key' }
            { name: 'STRIPE_SECRET_KEY', secretRef: 'stripe-secret-key' }
            { name: 'STRIPE_WEBHOOK_SECRET', secretRef: 'stripe-webhook-secret' }
            { name: 'SMTP_PASS', secretRef: 'smtp-pass' }
            { name: 'SMTP_USER', value: smtpUser }
            { name: 'MAIL_FROM', value: smtpUser }
            { name: 'AZURE_OPENAI_ENDPOINT', value: 'https://npi-oai-${uniq}.openai.azure.com/' }
            { name: 'AZURE_OPENAI_DEPLOYMENT', value: 'text-embedding-3-small' }
            { name: 'LLM_MODEL', value: llmModel }
            { name: 'PROG_PODOBIENSTWA', value: progPodobienstwa }
            { name: 'REDIS_HOST', value: ipPrywatneBazy }
            { name: 'REDIS_PORT', value: '6379' }
            { name: 'WEB_URL', value: webUrl }
            { name: 'COOKIE_SECURE', value: 'true' }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
          ]
          probes: empty(tag)
            ? []
            : [
                { type: 'Startup', httpGet: { path: '/api/v1/health', port: 3000 }, periodSeconds: 10, failureThreshold: 30 }
                { type: 'Liveness', httpGet: { path: '/api/v1/health', port: 3000 }, periodSeconds: 30 }
              ]
        }
      ]
      // Co najmniej jedna replika: w API działają kolejki (przypomnienia, wygasanie płatności), które nie mogą spać.
      scale: { minReplicas: 1, maxReplicas: 2 }
    }
  }
}

resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'web'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${tozsamosc.id}': {} } }
  dependsOn: [acrPull]
  properties: {
    managedEnvironmentId: srodowisko.id
    configuration: {
      ingress: { external: true, targetPort: 80 }
      registries: empty(tag) ? [] : [{ server: acr.properties.loginServer, identity: tozsamosc.id }]
    }
    template: {
      containers: [
        {
          name: 'web'
          image: empty(tag) ? obrazZastepczy : '${acr.properties.loginServer}/npi-web:${tag}'
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          env: [{ name: 'API_URL', value: 'http://api' }]
        }
      ]
      scale: { minReplicas: 0, maxReplicas: 2 }
    }
  }
}

// Alert przy wzroście błędów (wymaganie obserwowalności): ponad 5 nieudanych żądań w 5 minut.
resource alertBledow 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'npi-wzrost-bledow'
  location: 'global'
  properties: {
    severity: 2
    enabled: true
    scopes: [insights.id]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [{ name: 'bledy', metricName: 'requests/failed', operator: 'GreaterThan', threshold: 5, timeAggregation: 'Count', criterionType: 'StaticThresholdCriterion' }]
    }
  }
}

output acr string = acr.properties.loginServer
output webUrl string = webUrl
output bazaIp string = ipPrywatneBazy
