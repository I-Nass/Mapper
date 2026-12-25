/**
 * Framework-specific defensive security checklists generated from detected stacks.
 */

export interface SecurityChecklistItem {
  id: string;
  framework: string;
  title: string;
  check: string;
  severity: "high" | "medium" | "low";
}

interface FrameworkRule {
  framework: string;
  pattern: RegExp;
  items: Omit<SecurityChecklistItem, "framework">[];
}

const RULES: readonly FrameworkRule[] = [
  {
    framework: "Next.js",
    pattern: /next\.?js/i,
    items: [
      {
        id: "next-server-actions",
        title: "Verify Server Actions authorization",
        check: "Confirm every Server Action validates session identity and object ownership on the server.",
        severity: "high",
      },
      {
        id: "next-middleware",
        title: "Audit middleware matcher scope",
        check: "Check that middleware auth guards cover API routes, RSC payloads, and rewritten paths.",
        severity: "high",
      },
      {
        id: "next-public-env",
        title: "Review NEXT_PUBLIC_* variables",
        check: "Ensure no server secrets or private keys are prefixed with NEXT_PUBLIC_.",
        severity: "medium",
      },
    ],
  },
  {
    framework: "React",
    pattern: /\breact\b/i,
    items: [
      {
        id: "react-xss",
        title: "Audit dangerouslySetInnerHTML usage",
        check: "Verify untrusted HTML is sanitized (e.g. DOMPurify) before rendering.",
        severity: "high",
      },
      {
        id: "react-href",
        title: "Validate dynamic href/src URLs",
        check: "Block javascript: and data: URLs in user-controlled links.",
        severity: "medium",
      },
    ],
  },
  {
    framework: "Vue / Nuxt",
    pattern: /\b(?:vue|nuxt)\b/i,
    items: [
      {
        id: "vue-v-html",
        title: "Audit v-html bindings",
        check: "Confirm v-html never receives unsanitized user or API content.",
        severity: "high",
      },
      {
        id: "nuxt-runtime",
        title: "Review runtimeConfig.public exposure",
        check: "Ensure private API tokens remain strictly in server-only runtimeConfig.",
        severity: "medium",
      },
    ],
  },
  {
    framework: "Angular",
    pattern: /\bangular\b/i,
    items: [
      {
        id: "ng-sanitizer",
        title: "Audit DomSanitizer bypass calls",
        check: "Review all bypassSecurityTrust* usages for untrusted input.",
        severity: "high",
      },
    ],
  },
  {
    framework: "Svelte / SvelteKit",
    pattern: /\bsvelte/i,
    items: [
      {
        id: "svelte-raw",
        title: "Audit {@html ...} usage",
        check: "Ensure raw HTML blocks sanitize external input.",
        severity: "high",
      },
    ],
  },
  {
    framework: "Express / Node.js",
    pattern: /\b(?:express|node\.?js|fastify|nestjs|koa)\b/i,
    items: [
      {
        id: "node-helmet",
        title: "Confirm security headers middleware",
        check: "Verify Helmet or equivalent sets CSP, HSTS, X-Content-Type-Options, and disables X-Powered-By.",
        severity: "medium",
      },
      {
        id: "node-rate-limit",
        title: "Verify API rate limiting & CORS",
        check: "Check that CORS allowlists explicit origins and auth endpoints are rate-limited.",
        severity: "medium",
      },
    ],
  },
  {
    framework: "Django",
    pattern: /\bdjango\b/i,
    items: [
      {
        id: "django-debug",
        title: "Confirm DEBUG=False in production",
        check: "Verify stack traces, settings, and SQL queries are not exposed on 404/500 responses.",
        severity: "high",
      },
      {
        id: "django-csrf",
        title: "Check CSRF & ALLOWED_HOSTS",
        check: "Confirm CsrfViewMiddleware is active and ALLOWED_HOSTS does not use '*'.",
        severity: "high",
      },
    ],
  },
  {
    framework: "PHP / Laravel",
    pattern: /\b(?:php|laravel|symfony|codeigniter)\b/i,
    items: [
      {
        id: "php-expose",
        title: "Disable expose_php & debug mode",
        check: "Set expose_php=Off and APP_DEBUG=false in production environments.",
        severity: "medium",
      },
      {
        id: "php-cookie",
        title: "Harden session cookie flags",
        check: "Ensure session.cookie_httponly, session.cookie_secure, and SameSite are enabled.",
        severity: "high",
      },
    ],
  },
  {
    framework: "WordPress",
    pattern: /\bwordpress\b/i,
    items: [
      {
        id: "wp-xmlrpc",
        title: "Restrict xmlrpc.php and user enumeration",
        check: "Disable unnecessary xmlrpc.php methods and review /wp-json/wp/v2/users exposure.",
        severity: "medium",
      },
      {
        id: "wp-plugins",
        title: "Audit plugin versions and file listing",
        check: "Verify wp-content/uploads directory listing is disabled and plugins are patched.",
        severity: "high",
      },
    ],
  },
  {
    framework: "GraphQL",
    pattern: /\bgraphql|apollo\b/i,
    items: [
      {
        id: "gql-introspection",
        title: "Restrict production introspection",
        check: "Disable GraphQL schema introspection or require authentication in production.",
        severity: "medium",
      },
      {
        id: "gql-depth",
        title: "Enforce query depth & complexity limits",
        check: "Protect resolvers against deeply nested queries and batching abuse.",
        severity: "medium",
      },
    ],
  },
];

export function buildFrameworkChecklists(techNames: readonly string[]): SecurityChecklistItem[] {
  const joined = techNames.join(" ");
  const items: SecurityChecklistItem[] = [];
  const seen = new Set<string>();

  for (const rule of RULES) {
    if (!rule.pattern.test(joined)) continue;
    for (const item of rule.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push({ ...item, framework: rule.framework });
    }
  }
  return items;
}
