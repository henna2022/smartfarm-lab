#pragma once
// Factory-only: copy to config_personal.h. Never commit real credentials.
#define DEVICE_ID "00000000-0000-4000-8000-000000000000"
#define DEVICE_TOKEN "0000000000000000000000000000000000000000000000000000000000000000"
#define PERSONAL_API_ORIGIN "https://your-personal-app.example.com"
// Complete trusted root CA for the HTTPS origin, including PEM delimiters.
static const char ROOT_CA_PEM[] = R"PEM(-----BEGIN CERTIFICATE-----
REPLACE_WITH_REAL_ROOT_CA
-----END CERTIFICATE-----
)PEM";
