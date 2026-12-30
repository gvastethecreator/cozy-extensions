# Build your first extension

Build a poster workflow and check what it sends to Studio. You can do this without a provider, a model or a running Studio.

## Get the source

Start in an empty folder with Git, Bun 1.5.0 and PowerShell. Use two sibling checkouts. Use Studio 1.0.0-beta.2 for this exercise.

```powershell
git clone --depth 1 --branch v1.0.0-beta.2 https://github.com/gvastethecreator/cozy-studio.git
git clone --single-branch --branch main --no-tags https://github.com/gvastethecreator/cozy-extensions.git
cd cozy-studio
bun install --frozen-lockfile
cd ../cozy-extensions
bun install --frozen-lockfile
```

Studio supplies the API types, manifest parser and UI test dependencies. If your matching Studio checkout is elsewhere, set `COZY_STUDIO_DIR` to its absolute path.

## Add a workflow

Copy the [template](../templates/workflow) once. Keep the folder name `workflow` for this exercise. The build checks it against the name in `SKILL.md`.

```powershell
Copy-Item -Recurse templates/workflow extensions/workflow
bun run build workflow
```

Look for `dist/example.workflow-template/extension.json`. The folder name after `dist/` comes from the manifest ID.

Run the built server directly to inspect a draft. This example calls the same builder as Create.

```powershell
bun -e "import server from './dist/example.workflow-template/server/index.js'; const app = await server({}); const poster = app.workflows['example.workflow-template/poster']; const draft = poster.buildSpec({task:'image_generate', prompt:'An autumn market', params:{mood:'bold'}, references:[]}); console.log(draft.directives.sections[0].directives[0])"
```

Expect `Mood` and `bold`. Change `bold` to `calm` and run the last command again. This only works with an empty server context because the example needs no Studio services.

## Make it yours

1. Replace `example.workflow-template` in the [manifest](../templates/workflow/extension.json) and [shared builder](../templates/workflow/shared/poster.ts). Keep the same recipe ID in both and in the agent guide.
2. Rename the folder, package and skill together. Give your workflow a title and instructions in English and Spanish.
3. Change the [parameter schema](../templates/workflow/schemas/poster.params.json), [controls](../templates/workflow/ui/index.tsx) and builder together. Rebuild by folder name and run the [checks](../CONTRIBUTING.md#check-your-change).

See the [SDK reference](sdk.md) for the server and UI entry points.

## Try it in Studio

Use a separate development copy of Studio with its own profile, Library and image folder. Point `STUDIO_EXTENSION_SOURCES` at the absolute path of this checkout's `dist` folder before starting that copy. Choose free UI and server ports. The installed copy of an ID takes priority over a development folder.

In **Settings → Extensions**, review the local code and permissions before you turn it on. Open **Create → Poster**. After an edit, rebuild the extension and choose **Reload** in Settings. Check both languages. A generation request can spend provider usage.
