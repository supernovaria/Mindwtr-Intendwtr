# Intendwtr
Daily focus layer for Mindwtr

## Emily's setup tasks
Tasks for initial setup

### Google Calendar (V1)
- [ ] Go to [console.cloud.google.com](https://console.cloud.google.com) and create a new project, e.g. "Daily focus".
- [ ] In APIs & Services → Library, search for **Google Calendar API** and click Enable.
- [ ] Go to **Google Auth Platform → Branding**. If it says it isn't configured yet, click Get Started. Enter an app name and your email as support email.
- [ ] Under **Audience**, choose **External** and add your own Google account as a test user.
- [ ] Under **Data Access**, add the scope `https://www.googleapis.com/auth/calendar.events` (read and edit events). Add `calendar.calendarlist.readonly` too, so the app can list your calendars.
- [ ] Go to **Google Auth Platform → Clients → Create Client**, choose **Desktop app**, give it a name, and click Create.
- [ ] Download the JSON file with the client ID and secret. In Intendwtr, open ⚙ Settings → Google Calendar → **Choose the downloaded file…**, then **Connect Google Calendar**. Keep the file out of any public repo or git history.
- [ ] Back under **Audience**, click **Publish app** to set it to "In production". In "Testing" mode, Google expires your login every 7 days. You don't need to submit it for verification. When you first log in, you'll see an "unverified app" warning: click Advanced → continue.

### Dropbox (later, for mobile)
Desktop doesn't need this, because it reads the file from your local Dropbox folder.

- [ ] Go to [dropbox.com/developers/apps](https://www.dropbox.com/developers/apps) and click **Create app**.
- [ ] Choose **Scoped access** and **Full Dropbox** (Mindwtr's file sits outside an app-specific folder), then name the app.
- [ ] In the **Permissions** tab, enable `files.content.read`, `files.content.write` and `files.metadata.read`, then click Submit.
- [ ] Note the **App key** from the Settings tab. Add the redirect URL Claude Code gives you once the mobile app exists.
- [ ] Leave "Allow public clients (PKCE)" allowed, since a phone app can't keep a secret safe.
