import { cn } from "@/lib/utils";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, ReactNode } from "react";
import { CONTRACT } from "@/contract";

// Unlike the zh-only fixtures elsewhere in this file class, this copy shipped
// unconditionally in English, so even a Chinese product hit this in its own product's
// off-language screen. A module-scope constant rather than a class member, since it
// depends only on the compiled contract and not on any instance state.
const isChinese = String(CONTRACT.locale ?? "").split(/[-_]/u)[0].toLowerCase() === "zh";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        // `data-error-boundary` is how an automated pass tells this screen from a page.
        // React routes a render-time throw here, so `page.on('pageerror')` never fires
        // for one -- a browser pass listening for uncaught errors sees nothing while the
        // product shows a stack trace to its user, and every geometry measurement it
        // takes describes *this* screen rather than the View it asked for. The attribute
        // is the only stable handle: the copy is bilingual and the classes are shared.
        <div
          data-error-boundary
          className="flex items-center justify-center min-h-screen p-8 bg-background"
        >
          <div className="flex flex-col items-center w-full max-w-2xl p-8">
            <AlertTriangle
              size={48}
              className="text-destructive mb-6 flex-shrink-0"
            />

            <h2 className="text-xl mb-4">
              {isChinese ? "发生了意外错误。" : "An unexpected error occurred."}
            </h2>

            <div className="p-4 w-full rounded bg-muted overflow-auto mb-6">
              <pre className="text-sm text-muted-foreground whitespace-break-spaces">
                {this.state.error?.stack}
              </pre>
            </div>

            <button
              onClick={() => window.location.reload()}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg",
                "bg-primary text-primary-foreground",
                "hover:opacity-90 cursor-pointer"
              )}
            >
              <RotateCcw size={16} />
              {isChinese ? "重新加载页面" : "Reload Page"}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
