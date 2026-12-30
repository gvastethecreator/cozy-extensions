# Contribute to Cozy Extensions

For a first change, [build a poster workflow](docs/quick-start.md). For a bug, use the [reporting guide](SECURITY.md). Check the [catalog](index-api-1.38.json) before describing an extension as available.

## Find the right file

| Change | Start here |
| --- | --- |
| Name, compatibility or permissions | `extensions/<folder>/extension.json` |
| What the user sees or the server does | `ui/`, `server/` and any `shared/` code inside that folder |
| Tool inputs and workflow controls | `schemas/` and the [SDK reference](docs/sdk.md) |
| Model downloads or provider graphs | `runtime/`, `models/` and `presets/` |
| Help | The extension README, `usage.json` in Settings and `SKILL.md` for agents |
| Shared helpers | [SDK](sdk/src) and [local depth](extensions/shared/depth) |
| Validation, builds and releases | [Tools](tools) and [release procedure](docs/releases.md) |

Keep changes to the Extension API in Studio.

## Check your change

Use the [quick start](docs/quick-start.md) to get Studio 1.0.0-beta.2 and its dependencies. Check the value of `STUDIO_EXTENSION_API_VERSION` in Studio's `packages/shared/src/extensionApi/manifest.ts`.

Use that checkout as the sibling folder `../cozy-studio` or set `COZY_STUDIO_DIR` to its absolute path. Run these commands from the root of Cozy Extensions.

```sh
bun run check
bun test
bun run build
```

- **Check** runs TypeScript and validates manifests, guides, usage steps, runtime catalogs and provider presets. It scans text for local paths, emails and keys.
- **Test** runs the Bun tests, including workflow views with Studio's React and DOM dependencies.
- **Build** writes `dist/<id>/` for each extension. To build one, pass its source folder name. For example, run `bun run build camera`. Camera View requires Studio's Three.js 0.188.0 and matching types.

For a UI change, [try the build in a separate Studio](docs/quick-start.md#try-it-in-studio). Test the action, its empty state and recovery from a likely error in both languages. Check each new permission against the operation that needs it.

## Refresh the gallery

Check the names, versions and starter labels against the [published catalog](index-api-1.38.json). Match each guide’s requirements and permissions to the manifest in the published ZIP. Update the README links, summary and images together. Check the gallery in both GitHub themes.

## Open a pull request

Explain what someone can now do, how to reproduce the original problem and which checks passed. Link the affected guide. Flag changes to permissions, data formats, model licenses or Studio requirements. Keep unrelated formatting out of the diff.

Use synthetic fixtures. For documentation pictures, use an isolated profile and only synthetic images or artwork cleared for publication. Check visible labels and file metadata for personal details. Keep local data, model files, generated builds, archives and test logs out of Git.
