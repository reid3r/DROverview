# Security and privacy

## The demo
- Fictional data only. Stored in the visitor's own browser (`localStorage`); nothing is sent to a server, and there is no analytics.
- Sign-in is an email and password form. Every demo account uses the password `demo`, checked in the browser. Permission rules are enforced in the domain functions so the behavior is realistic, but anyone with the browser can change local data. **The demo is not a secure system and must not hold real client information.**
- Messages and reminders are logged as simulated. File "uploads" choose a named sample; no file is read or stored.
- The repository is private (Nov 29). Private reference material (interview, course files, original spec) still lives in `private/`, and PDF/PPTX/DOCX files are git-ignored. Never commit secrets: CI needs none.

## Gate before any real client data (pilot)
1. Server-side authentication for every person (password + MFA, or SSO), session security, rate limits.
2. Server-side authorization on every record: tenant and client isolation, least privilege, staff vs owner rights, tests for cross-client access denial.
3. Encrypted document storage with short-lived signed links, upload type and size checks, malware scanning.
4. Approved email/SMS provider for reminders, with opt-out and quiet hours.
5. Audit log retention, backups and restore tests, data retention and deletion policy.
6. Independent security review and professional/regulatory review of client data handling, fees and communications.
