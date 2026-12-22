---
"@pylo/expo": patch
---

Stores the session tokens in the keychain with `AFTER_FIRST_UNLOCK` instead of the default `WHEN_UNLOCKED`. An app woken in the background on a locked iPhone, for a push or a Live Activity token update, could not read its tokens and showed the login screen; a refresh in that state rotated the token on the server but failed to save it, so the next start sent the old one and Pylo ended the session. Tokens saved by older versions keep working and take the new setting on their next refresh.
