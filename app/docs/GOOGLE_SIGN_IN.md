# Google sign-in setup

StudyFlow supports Google account creation, sign-in and linking to an existing
password account. Google credentials are optional. Password sign-in remains
available when Google is unconfigured.

## Create the OAuth client

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or
   select a project.
2. Open Google Auth Platform and configure the app name, support email and
   audience. For an app open to students outside your organization, choose
   External. While the app is in testing, add the Google accounts you want to
   test with as test users.
3. Under Clients, create an OAuth client of type Web application.
4. Add an authorized redirect URI matching your deployed address exactly.
   For the current PythonAnywhere site use
   `https://muhammadumer1.pythonanywhere.com/auth/google/callback`.
5. Copy the client ID and client secret. Keep the secret private.

Google may require publishing, branding or domain verification before wider
distribution. Review the Google Auth Platform publishing and verification
requirements for your project. See the
[Google web server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server).

## Configure PythonAnywhere

In Files, open `/home/muhammadumer1/studyflow-ai/app/.env`. Create it if it does
not exist. Add these lines using your actual credentials.

```text
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
```

Keep your existing WSGI settings, including the correct `PUBLIC_URL` and
`COOKIE_SECURE=1`. Never commit the .env file or share its contents. Reload the
web app from the Web tab after saving.

PythonAnywhere free accounts restrict outgoing connections. Google API domains
are on its published [allowlist](https://www.pythonanywhere.com/whitelist/),
but a successful end-to-end sign-in still depends on the hosting configuration.
If requests fail, check the PythonAnywhere error log and the
[outbound access guide](https://help.pythonanywhere.com/pages/403ForbiddenError/).

## Use and test

Open Create account or Sign in and select Continue with Google. A new Google
identity creates a workspace. If the email already belongs to a password
account, sign in with that password and use Settings → Link Google account.
The Google account must have the same verified email. Linking requires a
currently signed-in session.

The app uses a short-lived, single-use state value and PKCE, then retrieves the
verified identity from Google's userinfo endpoint. It stores the Google
subject, email and display name, without storing access or refresh tokens.
Google-only accounts do not have a usable local password unless password
recovery is configured and used.

For local testing, create a separate OAuth client with
`http://localhost:8000/auth/google/callback`, set
`PUBLIC_URL=http://localhost:8000` and leave `COOKIE_SECURE=0`. Start
the app and visit `http://localhost:8000`.
