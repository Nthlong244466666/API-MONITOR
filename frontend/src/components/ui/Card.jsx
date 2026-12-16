import clsx from "clsx";

export default function Card({ children, className = "" }) {
  return (
    <div
      className={clsx(
        "rounded-2xl border border-line bg-panel p-5 shadow-card sm:p-6",
        className
      )}
    >
      {children}
    </div>
  );
}