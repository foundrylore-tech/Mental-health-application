import { useId, type Ref, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { controlClasses, FieldShell, fieldDescribedBy } from "./field";

export type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  ref?: Ref<HTMLTextAreaElement>;
};

export function Textarea({ id: idProp, label, hint, error, required, rows = 4, className, ...props }: TextareaProps) {
  const generated = useId();
  const id = idProp ?? generated;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required}>
      <textarea
        id={id}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={fieldDescribedBy(id, hint, error)}
        className={cn(controlClasses, "min-h-28 resize-y py-3 leading-relaxed", className)}
        {...props}
      />
    </FieldShell>
  );
}
