# Glance

Publish a page, dashboard, or report and review it together in the browser. Highlight text to leave a comment, then ask your coding agent to read the feedback and update the same link.

## Get started

Sign in with Google. Employees can publish from the dashboard or the CLI. Invited guests sign in with the address on their invitation and see the pages shared with them.

- **Private** pages stay with the owner unless shared directly.
- **Members** pages are available to the project space.
- **Team** pages are available to employees. Guests can also review team pages in their assigned spaces.

To invite an external reviewer, open **Admin → Guests**. Select group spaces or leave the selection empty to share individual pages. Save the invitation and send the sign-in link.

## CLI

Replace `<your-instance>` with the hostname you use to sign in.

```sh
curl -fsSL https://<your-instance>/api/install | sh
glance login
glance deploy ./my-report --visibility private
glance comments <space/slug>
```

On Windows, run `irm https://<your-instance>/api/install.ps1 | iex` in PowerShell. Run `glance` to list commands.

For the agent skill, run `npx skills add drhine6/glance`. For automation, create an API key under Settings → API keys and see the [HTTP API](packages/api/API.md).

## Development

See the [contributing guide](CONTRIBUTING.md), [deployment guide](VERCEL.md), and [security policy](SECURITY.md). This fork uses the [MIT license](LICENSE).
