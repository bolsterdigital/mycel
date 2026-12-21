// Both addresses use the document editor. The edition workbench keeps the newsletter navigation.
const workbench = /^\/admin\/([^/]+)\/nieuwsbrief\/edities\/([^/]+)\/inhoud$/;

export const editionOverviewPath = (tenant: string, id: string) =>
  `/admin/${tenant}/nieuwsbrief/edities/${id}`;

export const editionWorkspacePath = (tenant: string, id: string) =>
  `${editionOverviewPath(tenant, id)}/inhoud`;

export function editionEditorTarget(path: string): string | undefined {
  const match = workbench.exec(path);
  return match ? `/admin/${match[1]}/content/${match[2]}` : undefined;
}
