# Platform Extensions (`extensions/`)

This directory holds **platform-side plugins and extensions** installed directly onto self-hosted services — distinct from Claude Code plugins (which live inside `plugins/thornex-engineering/`).

## When to Add a Platform Extension vs. Using Built-In API Auth

Prefer the platform's built-in API/OAuth auth first whenever it covers your needs. Add a custom extension here only when you need:

- Custom REST endpoints not exposed by default
- Custom webhooks, reports, or workflow hooks
- Custom OAuth/SSO endpoints on a self-hosted service

## Planned Extensions

### Kimai 2 (`extensions/kimai/`)

- **Do we need a PHP plugin just for MCP auth?** **No.** Kimai 2 supports per-user **Bearer API tokens** (`Authorization: Bearer <token>`, generated in each user's Kimai profile) out of the box. Our `connectors/kimai` connector can use `@ai-bridge/auth-core`'s `createTokenLinkHandler` immediately with zero PHP code.
  *(Note: legacy `X-AUTH-USER` / `X-AUTH-TOKEN` API passwords were removed in Kimai 2 in mid-2026 in favor of Bearer tokens.)*
- **Can we build custom Kimai plugins in PHP?** **Yes.** Kimai 2 loads custom Symfony bundles from `var/plugins/<Name>Bundle/` implementing `App\Plugin\PluginInterface`. Any route added under `/api/...` automatically inherits Kimai's Bearer token security firewall (`$this->getUser()`).
- **Recommended layout when you add one:**

```text
extensions/kimai/
└── ThorneBridgeBundle/
    ├── composer.json               # "type": "kimai-plugin"
    ├── ThorneBridgeBundle.php      # implements App\Plugin\PluginInterface
    ├── Controller/                 # #[Route('/api/v1/...')] controllers
    ├── DependencyInjection/
    └── Resources/config/
        ├── routes.yaml
        └── services.yaml
```

Deploy by copying/mounting the bundle into Kimai's `var/plugins/` directory and running `bin/console cache:clear`.
