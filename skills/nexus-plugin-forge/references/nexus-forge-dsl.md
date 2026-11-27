# NEXUS Forge declarative plugin DSL

This reference describes the runtime contract used by NEXUS API plugins. The
normative schema is `src/shared/forge.ts`; this document explains how to use it.

## Package

An installed plugin lives at:

```text
<NEXUS userData>/forge/<plugin-id>/
  plugin.json
  connection.json        # created by the connection panel, never hand-authored
```

`plugin.json`:

```json
{
  "schemaVersion": 1,
  "id": "forge-weather",
  "name": "天气概览",
  "description": "显示当前天气与未来几小时变化。",
  "version": "1.0.0",
  "api": {
    "defaultBaseUrl": "https://api.example.com",
    "authType": "bearer",
    "authHeader": "Authorization",
    "authQueryParameter": "api_key"
  },
  "widgets": [
    {
      "id": "forge-weather.current",
      "name": "当前天气",
      "description": "当前温度、体感与未来三小时。",
      "icon": "cloud-sun",
      "refreshSeconds": 300,
      "design": {
        "archetype": "monitor",
        "accent": "ocean",
        "compactEmphasis": "number"
      },
      "request": {
        "path": "/v1/weather",
        "query": [
          {
            "key": "city",
            "value": "{{vars.city}}"
          }
        ]
      },
      "display": {
        "compact": {
          "label": "WEATHER",
          "primary": "{{response.current.temp}}°",
          "secondary": "{{response.location.name}}"
        },
        "expanded": {
          "eyebrow": "LIVE WEATHER",
          "title": "{{response.location.name}}",
          "description": "{{response.current.condition.text}}",
          "metrics": [
            {
              "label": "温度",
              "value": "{{response.current.temp}}°"
            },
            {
              "label": "体感",
              "value": "{{response.current.feelslike}}°"
            }
          ],
          "list": {
            "source": "forecast.forecastday.0.hour",
            "title": "{{item.time}}",
            "detail": "{{item.condition.text}}",
            "meta": "{{item.temp_c}}°",
            "maxItems": 3
          }
        }
      }
    }
  ]
}
```

## Identifier rules

- Plugin ID: `forge-` followed by lowercase letters, digits, and hyphens.
- Widget ID: the plugin ID, a dot, then a lowercase widget slug.
- Widget IDs must be unique in the package.
- Version: `major.minor.patch`.
- A package has one to four widgets.

## Request rules

- Only `GET` is supported.
- `request.path` starts with `/` but is resolved relative to the configured
  base URL. A base URL ending in `/v1` keeps `/v1` in the request path.
- Query keys use letters, digits, dots, hyphens, or underscores.
- `{{vars.key}}` reads a non-secret plugin parameter. NEXUS URL-encodes a
  variable inserted into the path.
- Configure authentication in the connection panel. Do not add credential
  headers or query parameters to `plugin.json`.
- Redirects are rejected. Responses are limited to 1 MB.
- Non-JSON responses are exposed as `{ "text": "..." }`.

## Display templates

Templates support these roots:

- `{{response.a.b}}` reads the API response.
- `{{vars.city}}` reads a connection variable.
- `{{item.a}}` reads one list item.

Numeric array indexes are allowed, for example `forecast.0.temp`. Missing values
render as empty strings. Templates are plain text interpolation; expressions,
function calls, indexing syntax, and scripts are not supported.

The expanded `list.source` is a dot path into the API response. If it is empty,
the response root is used. That value must be an array. `maxItems` is 1-12.

## Native design grammar

Every widget selects one design object. NEXUS applies the corresponding layout
and color treatment; arbitrary CSS is not accepted.

- `metric`: one to four dominant numbers.
- `monitor`: status-oriented metrics with an optional recent-events list.
- `feed`: a chronological or stream-like list is the primary content.
- `narrative`: a short summary or explanation is the primary content.

Accents are semantic and restrained:

- `emerald`: health, success, general status;
- `ocean`: information, infrastructure, developer tools;
- `violet`: knowledge and creative content;
- `amber`: attention, usage and cost;
- `rose`: risk and failures;
- `graphite`: neutral utility.

`compactEmphasis` is `number`, `status`, or `title`. Use it to describe what the
compact surface should make unmistakable, not as free-form styling.

## Icons

Allowed icon values:

`activity`, `cloud-sun`, `code`, `database`, `dollar`, `gauge`, `globe`,
`heart-pulse`, `list`, `package`, `rss`, `server`, `sparkles`, `waves`, `wind`.

## Connection behavior

The NEXUS Forge connection panel stores:

- `baseUrl`;
- `authType`: `none`, `bearer`, `header`, or `query`;
- `authHeader` for custom-header authentication;
- `authQueryParameter` for query authentication;
- the encrypted API key;
- non-secret variables;
- fixed non-secret headers.

`bearer` always sends `Authorization: Bearer <secret>`. Custom headers and query
authentication use the configured name. Fixed header values may use
`{{vars.name}}`, but credentials belong in the encrypted API-key field.

## Validation checklist

1. Parse the object with `forgePluginSchema`.
2. Confirm every widget ID begins with `<plugin.id>.`.
3. Confirm every request path stays on the configured origin.
4. Confirm response mappings match a real or explicitly marked unverified shape.
5. Confirm no secret, executable code, absolute API URL, or write method exists.
6. Exercise a live GET only when the user has authorized access and it is safe.
