# Oxford Claude tutor — private-use proxy

The GitHub Pages app is static. Deploy this Worker separately; never put an Anthropic API key in the app or repository. Requires a Cloudflare account, Node.js, Wrangler 4.36+ and a Claude API workspace with billing enabled.

From this directory, run:

```sh
npx wrangler@latest login
npx wrangler@latest deploy
npx wrangler@latest secret put ANTHROPIC_API_KEY
npx wrangler@latest secret put APP_ACCESS_TOKEN
```

Generate a random app access token of at least 32 characters (for example, `openssl rand -hex 32`). Enter it at the second secret prompt, then enter the same token in Oxford Settings > Claude AI. Enter the deployed HTTPS workers.dev URL in Oxford settings. The token is stored in browser sessionStorage, not the learning backup. The actual Claude API key stays on the Worker. The connection test only verifies proxy configuration and authentication, not Claude billing or API credentials. Click an AI correction button to make the first billable request.

The Worker allows only the Oxford GitHub Pages origins (CORS is not authentication), requires a separate random token, limits requests approximately to 6/min per Cloudflare location, limits input and output, and never accepts client-supplied system prompts or model IDs. Configure a separate Anthropic workspace spend limit as well; the Worker rate limit is not a global daily budget. Do not submit patient information or other sensitive data. Claude receives the sentence and task context. AI feedback is fallible and does not evaluate acoustic pronunciation. Rotate both credentials if compromised. No API calls are made on page load.
