import { RotateCcw, TriangleExclamationPoint } from 'lucide-react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button, buttonClasses } from '@/components/ui/button';

/** Route-level error boundary: never shows a blank screen or a stack trace. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-6 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <TriangleExclamationPoint className="size-5" />
      </span>
      <h1 className="text-xl font-semibold tracking-tight">
        {notFound ? 'Page not found' : 'Something went wrong'}
      </h1>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">
        {notFound
          ? "The page you're looking for doesn't exist."
          : 'An unexpected error stopped this page from loading. Try again, or head back to the dashboard.'}
      </p>
      <div className="mt-6 flex gap-2">
        {!notFound && (
          <Button
            variant="secondary"
            leftIcon={<RotateCcw className="size-4" />}
            onClick={() => window.location.reload()}
          >
            Reload
          </Button>
        )}
        <Link to="/dashboard" className={buttonClasses('primary')}>
          Go to dashboard
        </Link>
      </div>
    </div>
  );
}
