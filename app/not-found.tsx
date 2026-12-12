import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <p className="font-mono text-[13px] uppercase tracking-[0.08em] text-accent-strong">404</p>
      <h1 className="mt-3 text-4xl font-medium tracking-[-0.03em]">This page is not on the radar.</h1>
      <p className="mx-auto mt-3 max-w-md text-muted">The page you asked for does not exist. Your jobs are still right where you left them.</p>
      <Link href="/" className="btn btn-primary mt-8">
        Back to jobs
      </Link>
    </div>
  );
}
