export default function GlobalLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300">
      <div className="flex items-center gap-3 text-sm font-medium">
        <span className="h-4 w-4 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
        <span>Loading HRMS workspace...</span>
      </div>
    </div>
  );
}
