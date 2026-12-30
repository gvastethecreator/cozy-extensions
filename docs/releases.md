# Release an extension

A release has two parts. GitHub hosts the ZIP. Studio reads the [versioned catalog](../index-api-1.38.json) to decide what it can install.

## Prepare the candidate

1. Review the manifest version, Studio and API ranges, permissions, third-party notices and [changelog](../CHANGELOG.md). Compare them with the last published ZIP. Use a new version for changed package contents.
2. Check `RELEASE_SET` in [pack.ts](../tools/pack.ts). A default workflow gets `default: true` and a `workflowOffer` with recipe IDs and permissions. An on-demand workflow gets the offer only. Standalone entries get neither. The starter set must fit within 32 archives and 32 MiB.
3. Run the [repository checks](../CONTRIBUTING.md#check-your-change). Review any changed scripts before you run them.
4. Save any previous candidate you still need outside `packs/`. The next command clears that entire folder and rebuilds the release set.

```sh
bun run pack
```

The command writes local files only. Passing folder names selects those extensions explicitly, even outside the default release set. Review the selection before publishing.

## Verify the output

- Check the ZIP name, byte count and SHA-256 against the candidate entry. For Camera View, compare the Three.js path comments if the UI bundle differs between checkouts. Check each file against `sha256sums.json` inside the ZIP. Paths use forward slashes.
- Confirm the archive includes `extension.json`, `SKILL.md` and `usage.json` at the root. READMEs and gallery pictures stay in the repository.
- Compare `packs/index-api-1.38.json` with the published file. The script replaces entries by ID and retains the others. It seeds from [index.json](../index.json) only when the versioned file is absent. Both indexes use schema version 1.
- Keep `packs/index.json` byte-for-byte identical to the legacy file. Older clients can reject a whole index over one unknown permission. Studio defines the current filename in [extensions.ts](https://github.com/gvastethecreator/cozy-studio/blob/v1.0.0-beta.2/packages/shared/src/extensions.ts). The name can stay the same across API updates.
- Check a clean install and an upgrade in an isolated Studio. Verify the permissions shown, saved settings and any migration. After the reviewed catalog lands locally, [refresh the gallery](../CONTRIBUTING.md#refresh-the-gallery). Never reuse a screenshot of a different version as proof.
- The packer has no signer. Its `--sign` option refuses to proceed. Checksums detect changes to the expected bytes. They do not establish who authored the code.

## Publish in order

Only a maintainer with approval should publish. Upload each new ZIP as a GitHub release asset under the entry's exact `tag`. Download that asset and verify its size and hash again. Leave the live index alone if any check fails.

Publish the reviewed versioned catalog at the repository root only after all its assets are available. Reopen **Settings → Extensions** in Studio and verify the offered versions. Keep the previous assets available for older clients.
