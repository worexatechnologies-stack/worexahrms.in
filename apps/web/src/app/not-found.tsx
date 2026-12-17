import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-950 text-slate-100">
      <div className="max-w-md space-y-4">
        <p className="text-sm font-semibold uppercase tracking-widest text-emerald-400">404</p>
        <h1 className="text-2xl font-bold text-white">Page not found</h1>
        <p className="text-sm text-slate-400">
          The requested HRMS route does not exist or has moved.
        </p>
        <Link
          href="/"
          className="inline-block px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
        >
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
