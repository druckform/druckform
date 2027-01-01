---
title: Platform security audit
subtitle: Executive summary
author: Tarnbeck Security
date: 18 December 2026
confidentiality: Confidential
use: [consulting]
lang: en
---

We tested the booking platform of Norrvale Ferries. Two of nine findings need action before the
March release. Both concern session handling; the remaining seven are hardening measures that can
follow by the end of June.

:::finding{severity="high" id="F-01" title="Session tokens never expire"}
Issued tokens stay valid until the user logs out. A stolen token grants access indefinitely.

:::evidence
On 3 December 2026 the API accepted a test token issued on 27 October 2025, which we had
kept from our previous audit.
:::

:::recommendation
Limit the token lifetime to 12 hours and issue a new token when a user's role changes. Log every
refresh with the client ID.
:::
:::

# Recommendations

Fix F-01 and F-02 together, because both need changes in the same session service. We estimate five
days for these two and thirteen days for the other seven. We can repeat our tests in the week of
15 February 2027, three weeks before the release on 9 March.

::findings-summary

# Scope and method

Norrvale Ferries sells its tickets through a booking platform: a web shop, an API for the shop and
the mobile app, and an admin console for the service desk. Two testers examined all three from
30 November to 11 December 2026. They worked on the staging system, which runs the same version as
production, with one customer account and one service desk account. They also read the source code of
the login and the hosting configuration.

Payment pages were out of scope, as an external provider runs them. We did not test how the platform
behaves under heavy load.

We rate a finding by what an attacker gains and by what the attack requires.

| Severity | Meaning |
|---|---|
| High | An attacker can take over an account or read travel data directly, or can stay in an account without a time limit. |
| Medium | An attacker can get into an account or read travel data, but first needs a leaked password, a stolen key or a second weakness. |
| Low | The weakness reveals limited details, such as email addresses or software versions, or removes a protection. It gives no access to accounts or travel data. |

{widths="1,6"}

# Session handling

F-02 makes F-01 worse: a customer who suspects a theft changes the password, and the stolen token
keeps working.

:::finding{severity="high" id="F-02" title="A new password leaves other sessions open"}
Changing the password does not end the sessions on other devices. The customer has no way to lock out
someone who is already logged in.

:::evidence
1. We logged in to the same account in two browsers, A and B.
2. We changed the password in browser A.
3. Browser B could still open the bookings, change the email address and cancel a trip.
:::

:::recommendation
End all other sessions when the password or the email address changes. Add a button
to the account page that logs the customer out on all devices.
:::
:::

::pagebreak

# Hardening measures

None of these seven findings gives an attacker access by itself. Each makes another attack easier or its
damage greater.

:::finding{severity="medium" id="F-03" title="Login accepts unlimited attempts"}
We sent 5,000 wrong passwords for one account in ten minutes and could still log in afterwards. An
attacker can use this to try passwords leaked from other websites.

:::recommendation
Slow down logins after five failed attempts per account and after 50 per IP address and hour.
:::
:::

:::finding{severity="medium" id="F-04" title="Admin console needs only a password"}
The service desk can see and change every booking. Anyone in the office network who has a stolen
password can do the same.

:::recommendation
Require a second factor for all 34 service desk accounts, preferably a passkey.
:::
:::

:::finding{severity="medium" id="F-05" title="Database backups are not encrypted"}
The nightly backups hold names, addresses and travel dates in plain text. The storage is private, but
six people and two scripts have the key to it.

:::recommendation
Encrypt the backups before the upload and keep the key in the secrets manager. Delete backups after
35 days.
:::
:::

:::finding{severity="medium" id="F-06" title="Two libraries have known vulnerabilities"}
The web shop uses an image library and an XML parser with published security advisories. We found no
way to reach the vulnerable functions, but a second weakness could open one.

:::recommendation
Update both libraries and let the build fail when a dependency has an open advisory.
:::
:::

:::finding{severity="low" id="F-07" title="Error pages show internal details"}
A malformed booking number returns a page with the stack trace, file paths and the database version.

:::recommendation
Show a short message with an error number, and write the details to the log only.
:::
:::

:::finding{severity="low" id="F-08" title="Security headers are missing"}
The web shop sends neither `Strict-Transport-Security` nor `Content-Security-Policy`. Browsers
therefore allow a first visit without encryption and scripts from any source.

:::recommendation
Send both headers. Run the content policy in report mode for the first two weeks.
:::
:::

:::finding{severity="low" id="F-09" title="Logs contain email addresses"}
The API writes customers' full email addresses to the access log and keeps the log for a year.

:::recommendation
Log the customer number instead and shorten the storage time to 90 days.
:::
:::

# Schedule

The efforts are our estimates and include tests. They assume a developer who knows the code.

| Finding | Responsible | Days | Deadline |
|---|---|---:|---|
| F-01 Session tokens never expire | API team | 3 | 12 February 2027 |
| F-02 Sessions stay open | API team | 2 | 12 February 2027 |
| F-03 Unlimited login attempts | API team | 2 | 30 April 2027 |
| F-04 Admin console password | Service desk IT | 3 | 30 April 2027 |
| F-05 Unencrypted backups | Operations | 2 | 30 April 2027 |
| F-06 Vulnerable libraries | Web team | 1 | 30 April 2027 |
| F-07 Error pages | Web team | 1 | 30 June 2027 |
| F-08 Security headers | Web team | 2 | 30 June 2027 |
| F-09 Email addresses in logs | Operations | 2 | 30 June 2027 |
| **Total** | | **18** | |

{caption="Who fixes what, and by when" #schedule widths="4,2.2,0.8,2.3" .compact}
