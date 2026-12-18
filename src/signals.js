/*
 * What proves that a project uses a service, by hand (Trello #324). A service is only ever listed because one of
 * these names appeared in a file the scan reads; nothing is guessed from words or from addresses in the code.
 *
 * slug (from vendors.js) => the package names that prove it, per ecosystem:
 *   npm       a dependency of package.json (any kind)
 *   composer  a require or require-dev entry of composer.json
 *   pip       a requirement of requirements*.txt or pyproject.toml (names compared lower case, with - for _ and .)
 *   image     an `image:` of a compose file, without its tag
 *   file      the presence of a file by this exact name
 *
 * A pattern is a name, or a name ending in * for a family (`@stripe/*`, `google-cloud-*`). A service with no
 * entry here is never listed: the coverage is what this table says, and test/scan.test.js fails if an entry names
 * a slug that is not in vendors.js.
 */
export const SIGNALS = {
  stripe: { npm: ['stripe', '@stripe/*'], composer: ['stripe/stripe-php'], pip: ['stripe'] },
  supabase: { npm: ['supabase', '@supabase/*'], pip: ['supabase', 'supabase-py'], image: ['supabase/*'] },
  twilio: { npm: ['twilio', '@twilio/*'], composer: ['twilio/sdk'], pip: ['twilio'] },
  sendgrid: { npm: ['@sendgrid/*'], composer: ['sendgrid/sendgrid'], pip: ['sendgrid'] },
  firebase: { npm: ['firebase', 'firebase-admin', 'firebase-functions', '@firebase/*'], composer: ['kreait/firebase-php', 'kreait/laravel-firebase'], pip: ['firebase-admin'] },
  sentry: { npm: ['@sentry/*'], composer: ['sentry/sentry', 'sentry/sentry-laravel'], pip: ['sentry-sdk'], image: ['getsentry/*'] },
  auth0: { npm: ['auth0', 'auth0-js', '@auth0/*'], composer: ['auth0/auth0-php'], pip: ['auth0-python'] },
  okta: { npm: ['@okta/*'], composer: ['okta/sdk'], pip: ['okta'] },
  openai: { npm: ['openai'], composer: ['openai-php/client'], pip: ['openai'] },
  claude: { npm: ['@anthropic-ai/sdk'], composer: ['anthropic-ai/sdk'], pip: ['anthropic'] },
  openrouter: { npm: ['@openrouter/*'] },
  datadog: { npm: ['dd-trace', '@datadog/*'], composer: ['datadog/php-datadogstatsd'], pip: ['ddtrace', 'datadog'], image: ['datadog/*'] },
  posthog: { npm: ['posthog-js', 'posthog-node', '@posthog/*'], composer: ['posthog/posthog-php'], pip: ['posthog'] },
  launchdarkly: { npm: ['@launchdarkly/*', 'launchdarkly-*'], composer: ['launchdarkly/server-sdk'], pip: ['launchdarkly-server-sdk'] },
  pagerduty: { npm: ['@pagerduty/*'], pip: ['pagerduty', 'pdpyras'] },
  mailchimp: { npm: ['@mailchimp/*'], composer: ['mailchimp/marketing'], pip: ['mailchimp-marketing', 'mailchimp3'] },
  klaviyo: { npm: ['klaviyo-api', '@klaviyo/*'], composer: ['klaviyo/api'], pip: ['klaviyo-api'] },
  hubspot: { npm: ['@hubspot/*'], composer: ['hubspot/api-client'], pip: ['hubspot-api-client'] },
  intercom: { npm: ['intercom-client', '@intercom/*'], composer: ['intercom/intercom-php'], pip: ['python-intercom'] },
  zendesk: { npm: ['node-zendesk'], composer: ['zendesk/zendesk_api_client_php'], pip: ['zenpy'] },
  salesforce: { npm: ['jsforce', '@salesforce/*'], pip: ['simple-salesforce'] },
  docusign: { npm: ['docusign-esign'], composer: ['docusign/esign-client'], pip: ['docusign-esign'] },
  quickbooks: { npm: ['node-quickbooks', 'intuit-oauth'], pip: ['python-quickbooks'] },
  notion: { npm: ['@notionhq/client'], pip: ['notion-client'] },
  linear: { npm: ['@linear/*'] },
  atlassian: { npm: ['jira-client', 'jira.js'], pip: ['atlassian-python-api', 'jira'] },
  zapier: { npm: ['zapier-platform-*'] },
  postman: { npm: ['newman'] },
  shopify: { npm: ['@shopify/*', 'shopify-api-node'], composer: ['shopify/shopify-api'], pip: ['shopifyapi'] },
  webflow: { npm: ['webflow-api'] },
  'microsoft-365': { npm: ['@microsoft/microsoft-graph-client'] },
  aws: { npm: ['aws-sdk', '@aws-sdk/*'], composer: ['aws/aws-sdk-php'], pip: ['boto3', 'botocore'] },
  azure: { npm: ['@azure/*'], pip: ['azure-*'] },
  'google-cloud': { npm: ['@google-cloud/*'], composer: ['google/cloud*'], pip: ['google-cloud-*'] },
  digitalocean: { pip: ['python-digitalocean'] },
  cloudflare: { npm: ['cloudflare', '@cloudflare/*', 'wrangler'], composer: ['cloudflare/sdk'], pip: ['cloudflare'], image: ['cloudflare/*'] },
  vercel: { npm: ['vercel', '@vercel/*'], file: ['vercel.json'] },
  netlify: { npm: ['netlify', 'netlify-cli', '@netlify/*'], file: ['netlify.toml'] },
  github: { npm: ['@octokit/*', 'octokit'], composer: ['knplabs/github-api'], pip: ['pygithub'] },
  gitlab: { npm: ['@gitbeaker/*', '@gitlab/*'], pip: ['python-gitlab'] },
  tailscale: { image: ['tailscale/tailscale'] },
  // Every project of Node installs from the registry; listed once, from the file that says so.
  npm: { file: ['package.json'] },
};

/** Whether `name` matches one pattern: equal, or a family ending in *. */
export function matches(pattern, name) {
  return pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern;
}
