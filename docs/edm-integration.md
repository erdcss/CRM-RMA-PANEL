# EDM e-Belge integration — phase 1
Base: Railway production source branch infra/railway-b2b-safe-crm-20261201.
Admin route: /edm. Auth: existing requireAdmin middleware.
Test-only endpoint: https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc
Reference: https://docs.edmbilisim.com.tr/api/api-documentation/einvoice/efatura-soap-envelopes.html

Set EDM_TEST_USERNAME and EDM_TEST_PASSWORD in a non-production Railway environment, using EDM-provided service credentials. The optional EDM_TEST_SOAP_ACTION_PREFIX defaults to the conventional WCF EFaturaEDMPort namespace; verify the exact SOAP actions from the EDM WSDL before testing. Do not put credentials in Git, logs, or the browser.
Run npm run build and verify unauthorized users get 401/403. Check missing configuration, wrong credentials, timeout, successful login, counter (including zero), and logout. Confirm no secrets in responses.
Phase 1 intentionally has no invoice send, cancellation, customer lookup or data mutation. Future stages require test UBL-TR validation, order-to-invoice mapping, immutable ETTN/UUID, duplicate prevention, reconciliation after ambiguous errors, status polling, inbound invoices, PDF/XML, and explicit production release. Live endpoint and access must be supplied by EDM. Do not activate automatic issuance until approved.
