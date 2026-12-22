import type { LucideIcon } from './components/icons';
import { FileText, Kanban, GitCompare, Sparkles, FolderOpen, SlidersHorizontal } from './components/icons';
import { strings } from './strings';

export interface RouteDef {
  path: string;
  title: string;
  subtitle: string;
  /** Phase in docs/06 where the real screen is built. */
  phase: number;
  icon?: LucideIcon;
  /** Text in the left navigation (differs from the page title for Requirements). */
  navLabel?: string;
  /** Shown in the left navigation. */
  nav?: boolean;
  adminOnly?: boolean;
}

const p = strings.pages;
const ph = strings.placeholder;

export const routes: readonly RouteDef[] = [
  {
    path: '/requirements',
    title: p.requirements.title,
    subtitle: ph(p.requirements.phase),
    phase: 4,
    icon: FileText,
    navLabel: strings.nav.requirements,
    nav: true,
  },
  { path: '/new', title: p.newRequirement.title, subtitle: ph(p.newRequirement.phase), phase: 3 },
  {
    path: '/workflow',
    title: p.workflow.title,
    subtitle: ph(p.workflow.phase),
    phase: 7,
    icon: Kanban,
    navLabel: strings.nav.workflow,
    nav: true,
  },
  {
    path: '/matches',
    title: p.matches.title,
    subtitle: ph(p.matches.phase),
    phase: 8,
    icon: GitCompare,
    navLabel: strings.nav.matches,
    nav: true,
  },
  {
    path: '/ask-ai',
    title: p.askAi.title,
    subtitle: ph(p.askAi.phase),
    phase: 9,
    icon: Sparkles,
    navLabel: strings.nav.askAi,
    nav: true,
  },
  {
    path: '/files-sync',
    title: p.filesSync.title,
    subtitle: ph(p.filesSync.phase),
    phase: 10,
    icon: FolderOpen,
    navLabel: strings.nav.filesSync,
    nav: true,
  },
  {
    path: '/admin/form-settings',
    title: p.formSettings.title,
    subtitle: ph(p.formSettings.phase),
    phase: 5,
    icon: SlidersHorizontal,
    navLabel: strings.nav.formSettings,
    nav: true,
    adminOnly: true,
  },
];

export const defaultPath = '/requirements';
export const designPath = '/design';

export function findRoute(path: string): RouteDef | undefined {
  return routes.find((r) => r.path === path);
}
