---
"@druckform/core": patch
---

Update markdown-it to 15, which fixes several inputs that took quadratic time to parse.
Documents render as before: bare domains such as `www.example.com` are still turned into
links. New: URLs with an IPv6 address (`http://[::1]/`) are linked as well, and a link
without markup ends at a `…`.
