# Ted native mobile bridge

Companion contract for Stage 14. The installed PWA stays at `/mobile/ted/`. Native shells (iOS/Android) implement the same actions:

- Register a device, then grant capabilities one by one: Home, Health, Reminders, Alarms, Calendar, Contacts, Location.
- Reads require the matching permission. Writes also require a consumed server approval.
- Push uses `APNS_KEY` / `FCM_SERVER_KEY`. If both are unset the API returns HTTP 501.

See `bridge-contract.json`.
