<!-- The reader page: a native sign-in form for a visitor; for a reader their own account, one
     form per newsletter to leave it and a sign-out button (ADR 009: no JavaScript needed). Each
     newsletter row has one button, so no row of actions has to fit side by side. The honeypot
     sits out of sight and out of reach of password managers, like the form block's; `proof.js`
     fills `_proof` when it runs.

     The reader's own podcast addresses (ADR 048, podcast/reader-feeds.ts): per podcast a form that makes
     or shows the address, and two that ask before renewing or ending it. The address is on the
     page only in the answer to such a form, in a read-only field a reader can select and copy by
     hand; `/_site/copy-address.js` adds a button that copies it. The actions of one podcast are
     whole buttons that wrap, and the explanation stands open under them: it is what a reader
     needs before the first press. Rejected: a `details` for the explanation (it holds the one
     warning, that the address is personal) and a dialog for the question (it needs JavaScript). -->
<script lang="ts">
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const labels = $derived(data.labels);
  const feeds = $derived(data.labels.feeds);
  const shown = $derived(form && 'feed' in form ? form.feed : null);
  const failed = $derived(form && 'message' in form ? form : null);
</script>

<svelte:head>
  <title>{data.account ? labels.accountTitle : labels.title}</title>
  {#if data.form}<script type="module" src="/_form/proof.js"></script>{/if}
  {#if data.mark}<script type="module" src="/_site/paywall.js"></script>{/if}
  {#if shown}<script type="module" src="/_site/copy-address.js"></script>{/if}
</svelte:head>

<main class="page">
  {#if data.account && data.feeds.ask}
    {@const ask = data.feeds.ask}
    {@const words = feeds.ask[ask.kind]}
    <h1>{words.title.replace('{podcast}', ask.feed.title)}</h1>
    <p>{words.body}</p>
    <form method="post" action={ask.action}>
      <input type="hidden" name="podcast" value={ask.feed.podcast} />
      <input type="hidden" name="locale" value={ask.feed.locale} />
      <input type="hidden" name="mark" value={ask.feed.mark} />
      <button type="submit" class="button">{words.yes}</button>
    </form>
    <p><a href={ask.back}>{feeds.ask.no}</a></p>
  {:else if data.account}
    {@const account = data.account}
    <h1>{labels.accountTitle}</h1>
    {#if data.mark}
      <span hidden data-paywall-mark={data.mark.kind} data-key={data.mark.key}></span>
    {/if}
    {#if data.from}<p><a class="button" href={data.from}>{labels.from}</a></p>{/if}
    {#if account.withdrawn}
      <p role="status">{labels.withdrawn.replace('{list}', account.withdrawn)}</p>
    {/if}
    <dl class="reader-account">
      <dt>{labels.email}</dt>
      <dd>{account.email}</dd>
      {#if account.lastSeen}
        <dt>{labels.lastSeen}</dt>
        <dd>{account.lastSeen}</dd>
      {/if}
    </dl>

    <h2>{labels.access}</h2>
    {#if account.access.length}
      <ul class="reader-access">
        {#each account.access as entry (entry.name)}
          <li><strong>{entry.name}</strong>: {entry.status}</li>
        {/each}
      </ul>
      <p>{labels.accessChange}</p>
    {:else}
      <p>{labels.accessNone}</p>
    {/if}

    <h2>{labels.newsletters}</h2>
    {#if account.lists.length}
      <ul class="reader-lists">
        {#each account.lists as entry (entry.list)}
          <li>
            <span>{entry.label}</span>
            <form method="post" action={account.withdrawAction}>
              <input type="hidden" name="list" value={entry.list} />
              <button type="submit" class="button">{entry.button}</button>
            </form>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{labels.newslettersNone}</p>
    {/if}

    {#if data.feeds.list.length || data.feeds.ended}
      <section id="podcast-feeds" class="reader-feeds">
        <h2>{feeds.title}</h2>
        {#if data.feeds.ended}<p role="status">{feeds.ended}</p>{/if}
        {#if data.feeds.list.length}
          <p>{feeds.intro}</p>
          {#each data.feeds.list as feed (feed.podcast)}
            {@const answer = shown?.podcast === feed.podcast ? shown : null}
            {@const name = `feed-${feed.podcast}`}
            <div class="reader-feed">
              <h3 id={name}>{feed.title}</h3>
              {#if answer}
                {#if answer.outcome !== 'shown'}
                  <p role="status">{feeds[answer.outcome]}</p>
                {/if}
                <div class="signup">
                  <div class="field">
                    <label for="{name}-address">{feeds.address}</label>
                    <input
                      id="{name}-address"
                      type="url"
                      readonly
                      value={answer.address}
                      autocomplete="off"
                      spellcheck="false"
                    />
                  </div>
                </div>
                <p class="reader-feed-copy" hidden data-copy="{name}-address">
                  <button type="button" class="button">{feeds.copy}</button>
                  <span role="status" data-copied={feeds.copied}></span>
                </p>
              {/if}
              <div class="actions">
                {#if !feed.mark || !answer}
                  <form method="post" action={data.feeds.showAction}>
                    <input type="hidden" name="podcast" value={feed.podcast} />
                    <input type="hidden" name="locale" value={feed.locale} />
                    <button
                      type="submit"
                      class={feed.mark ? 'button secondary' : 'button'}
                      aria-describedby={name}>{feed.mark ? feeds.show : feeds.make}</button
                    >
                  </form>
                {/if}
                {#if feed.mark}
                  {#each ['renew', 'end'] as const as kind (kind)}
                    <form method="get" action={data.feeds.path}>
                      <input type="hidden" name="ask" value={kind} />
                      <input type="hidden" name="podcast" value={feed.podcast} />
                      <button type="submit" class="button secondary" aria-describedby={name}
                        >{feeds[kind]}</button
                      >
                    </form>
                  {/each}
                {/if}
              </div>
            </div>
          {/each}
          <h3>{feeds.howTitle}</h3>
          {#each feeds.how as line (line)}<p>{line}</p>{/each}
        {/if}
      </section>
    {/if}

    <p><a href={data.givingHref}>{labels.giving}</a></p>

    <h2>{labels.privacy}</h2>
    <p>{account.retention}</p>
    <p>{account.sessionEnds}</p>
    <form method="post" action={data.signoutAction}>
      <button type="submit" class="button">{labels.signout}</button>
    </form>
  {:else if data.form}
    <h1>{labels.title}</h1>
    <p>{labels.intro}</p>
    <form
      method="post"
      action={data.form.action}
      class="signup"
      data-proof={JSON.stringify(data.form.proof)}
    >
      {#if failed}
        <div class="error-summary" role="alert">
          <p>{failed.message}</p>
        </div>
      {/if}
      <input type="hidden" name="_started" value={data.form.startedToken} />
      <input type="hidden" name="_proof" value="" />
      {#if data.form.returnPath}
        <input type="hidden" name="return" value={data.form.returnPath} />
      {/if}
      <div class="hp" aria-hidden="true">
        <label for="reader-website">{labels.honeypot}</label>
        <input
          id="reader-website"
          name="website"
          type="text"
          tabindex="-1"
          autocomplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
        />
      </div>
      <div class="field" data-form-field>
        <label for="reader-email">{labels.email}</label>
        <input
          id="reader-email"
          name="email"
          type="email"
          autocomplete="email"
          required
          maxlength="320"
          value={failed?.email ?? ''}
        />
      </div>
      <button type="submit" class="button">{labels.submit}</button>
    </form>
  {:else}
    <h1>{labels.title}</h1>
    <p>{labels.suspended}</p>
  {/if}
</main>
