import { useId, type InputHTMLAttributes, type Ref } from "react";
import { cn } from "@/lib/cn";
import { controlClasses, FieldShell, fieldDescribedBy } from "./field";

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ id: idProp, label, hint, error, required, className, ...props }: InputProps) {
  const generated = useId();
  const id = idProp ?? generated;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required}>
      <input
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={fieldDescribedBy(id, hint, error)}
        className={cn(controlClasses, "h-12", className)}
        {...props}
      />
    </FieldShell>
  );
}
