import Link from 'next/link';

export function PortalBreadcrumb({
  section,
  current,
}: {
  section: string;
  current: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs text-slate-400 flex items-center gap-2">
      <Link href="/" className="hover:text-emerald-400 transition-colors">
        {section}
      </Link>
      <span>/</span>
      <span className="text-slate-200 font-medium">{current}</span>
    </nav>
  );
}
