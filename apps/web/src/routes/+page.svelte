<!-- The bare address of a development host, which belongs to no site: `decideSite` answers `root`
     only on a name in `devHosts`, empty in production unless someone fills it. So a developer is
     its reader, and its text is no catalog key. Rejected: a redirect to the admin, which hides that
     this address serves no site. -->
<svelte:head>
  <title>Dreamkit CMS</title>
</svelte:head>
<main>
  <h1>Dreamkit CMS</h1>
  <p>No site is at this address. In development a site is at <code>/&lt;slug&gt;</code>.</p>
  <p><a href="/admin">Admin</a></p>
</main>
