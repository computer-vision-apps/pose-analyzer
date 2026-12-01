# Serve the browser app

From a clean checkout with Node 22.13+ or 24, run:

```powershell
npm ci
npm run build:static
npm run preview
```

Open [the local site](http://127.0.0.1:5180/). Choose **Try synthetic sample**. Delete the session, then try a permitted file or **Start camera**. The first build needs access to the pinned model, or its verified local copy in `.local/pose_landmarker_lite.task`. Compilation places the script, model and WASM together under `dist/`. You can take this folder to a disconnected computer and serve it on localhost. Opening the HTML directly from disk cannot start the worker.

## Choose a host

The same build supports a domain root or a project subdirectory. Use HTTPS for camera permission on a remote domain. The deployment steps below are **not tested on hosted accounts**. Keep the Python API reachable only from your own computer.

| Host | Publish | Headers |
| --- | --- | --- |
| Cloudflare Pages | Select Direct Upload, create a Pages project and upload the contents of the built folder. Alternatively connect the repository with build command `npm run build:static` and output directory `dist`. | The generated `_headers` applies to static responses. |
| Vercel | Import the repository with the Other preset and Node 24. The root configuration selects the build command, output directory and headers. Check plan eligibility before enabling hosting. | `vercel.json` includes a self-only camera policy and the script and worker rules. |
| GitHub Pages | After approval, place only the built files and included `.nojekyll` at the root of a dedicated publishing branch. In Settings → Pages select that branch and its root. Keep the source branch separate. | The HTML includes a content security policy. Branch Pages cannot apply the custom response headers in the build. Use a header-capable host if you require frame-ancestor or permissions-policy enforcement. |

After publishing, check the served headers on the page **and worker**, start and stop a camera, then analyze a known recording. The network log should contain only same-origin asset reads and local blob playback. Roll back by restoring the last verified static folder as a unit, including its model and WASM files.

[GitHub Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Vercel configuration](https://vercel.com/docs/project-configuration/vercel-json) · [Cloudflare Pages headers](https://developers.cloudflare.com/pages/configuration/headers/)
