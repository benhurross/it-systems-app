"use client";

import { Check, ChevronsUpDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import {
  Controller,
  FormProvider,
  get,
  useFormContext,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from "react-hook-form";
import { Hint } from "@/components/hint";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type messages from "../../messages/en.json";
import { useReadOnly } from "./read-only";

type ValidationKey = keyof (typeof messages)["validation"];
const NONE = "__none";

export type Option = { value: string | number; label: string };

/** A form bound to react-hook-form. `TOut` is what the resolver hands to `onSubmit` after parsing. */
export function Form<TIn extends FieldValues, TOut extends FieldValues = TIn>({
  form,
  onSubmit,
  id,
  className,
  children,
}: {
  form: UseFormReturn<TIn, unknown, TOut>;
  onSubmit: SubmitHandler<TOut>;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const readOnly = useReadOnly();
  return (
    <FormProvider {...form}>
      <form id={id} onSubmit={readOnly ? (e) => e.preventDefault() : form.handleSubmit(onSubmit)} className={className} noValidate>
        {readOnly ? (
          <fieldset disabled className="contents">
            {children}
          </fieldset>
        ) : (
          children
        )}
      </form>
    </FormProvider>
  );
}

/** `description` is help, behind a question mark; `note` says something about this record now, in sight. */
type FieldProps = { name: string; label: string; description?: string; note?: string; optional?: boolean };

/** Label, control, hint and error for one field. Schema messages named `validation.*` are translated. */
function Shell({
  name,
  label,
  description,
  note,
  optional,
  horizontal,
  children,
}: FieldProps & { horizontal?: boolean; children: (id: string, invalid: boolean) => ReactNode }) {
  const t = useTranslations();
  const tv = useTranslations("validation");
  const { formState } = useFormContext();
  const id = useId();
  const message = get(formState.errors, name)?.message as string | undefined;
  const text = message?.startsWith("validation.") ? tv(message.slice(11) as ValidationKey) : message;

  return (
    <Field data-invalid={!!message} orientation={horizontal ? "horizontal" : undefined}>
      {horizontal && children(id, !!message)}
      <div className="flex items-center gap-1">
        <FieldLabel htmlFor={id}>
          {label}
          {optional && <span className="font-normal text-muted-foreground">{t("common.optional")}</span>}
        </FieldLabel>
        {description && <Hint>{description}</Hint>}
      </div>
      {!horizontal && children(id, !!message)}
      {note && <FieldDescription>{note}</FieldDescription>}
      {text && <FieldError>{text}</FieldError>}
    </Field>
  );
}

// Empty inputs become null for optional fields; a required field keeps "" so the schema reports it.
const emptyTo = (optional?: boolean) => (optional ? null : "");

export function TextField({
  type = "text",
  dir,
  autoComplete,
  placeholder,
  ...props
}: FieldProps & { type?: "text" | "email" | "password" | "url" | "tel"; dir?: "ltr"; autoComplete?: string; placeholder?: string }) {
  const { register } = useFormContext();
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Input
          id={id}
          type={type}
          dir={dir}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={invalid}
          {...register(props.name, { setValueAs: (v) => (v === "" ? emptyTo(props.optional) : v) })}
        />
      )}
    </Shell>
  );
}

export function NumberField({ step, min, ...props }: FieldProps & { step?: number; min?: number }) {
  const { register } = useFormContext();
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          dir="ltr"
          aria-invalid={invalid}
          {...register(props.name, {
            setValueAs: (v) => (v === "" || v === null ? (props.optional ? null : undefined) : Number(v)),
          })}
        />
      )}
    </Shell>
  );
}

export function DateField(props: FieldProps) {
  const { register } = useFormContext();
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Input
          id={id}
          type="date"
          aria-invalid={invalid}
          {...register(props.name, { setValueAs: (v) => (v === "" ? emptyTo(props.optional) : v) })}
        />
      )}
    </Shell>
  );
}

/** A local date and time from the browser, sent to the server as an instant. */
export function DateTimeField(props: FieldProps) {
  const { control } = useFormContext();
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Controller
          control={control}
          name={props.name}
          render={({ field }) => (
            <Input
              id={id}
              type="datetime-local"
              aria-invalid={invalid}
              value={field.value ? toLocalInput(field.value) : ""}
              onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value).toISOString() : null)}
              onBlur={field.onBlur}
            />
          )}
        />
      )}
    </Shell>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TextareaField({ rows = 4, ...props }: FieldProps & { rows?: number }) {
  const { register } = useFormContext();
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Textarea
          id={id}
          rows={rows}
          aria-invalid={invalid}
          {...register(props.name, { setValueAs: (v) => (v === "" ? emptyTo(props.optional) : v) })}
        />
      )}
    </Shell>
  );
}

export function SelectField({ options, ...props }: FieldProps & { options: Option[] }) {
  const t = useTranslations("common");
  const { control } = useFormContext();
  const numeric = typeof options[0]?.value === "number";
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Controller
          control={control}
          name={props.name}
          render={({ field }) => (
            <Select
              value={field.value == null || field.value === "" ? (props.optional ? NONE : "") : String(field.value)}
              // Radix reports "" when a value arrives before its hidden <select> has the options (a form
              // filled in after loading); no real choice is "", so it would only wipe the loaded value.
              onValueChange={(v) => v !== "" && field.onChange(v === NONE ? null : numeric ? Number(v) : v)}
            >
              <SelectTrigger id={id} aria-invalid={invalid} className="w-full" onBlur={field.onBlur}>
                <SelectValue placeholder={t("select")} />
              </SelectTrigger>
              <SelectContent>
                {props.optional && <SelectItem value={NONE}>{t("none")}</SelectItem>}
                {options.map((o) => (
                  <SelectItem key={o.value} value={String(o.value)}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      )}
    </Shell>
  );
}

/** A searchable picker for long lists such as employees or assets. */
export function ComboboxField({ options, placeholder, ...props }: FieldProps & { options: Option[]; placeholder?: string }) {
  const t = useTranslations("common");
  const { control } = useFormContext();
  const [open, setOpen] = useState(false);
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Controller
          control={control}
          name={props.name}
          render={({ field }) => {
            const selected = options.find((o) => o.value === field.value);
            return (
              <Popover modal open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id={id}
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    aria-invalid={invalid}
                    className="w-full justify-between font-normal"
                  >
                    <span className={selected ? "truncate" : "truncate text-muted-foreground"}>
                      {selected?.label ?? placeholder ?? t("select")}
                    </span>
                    <ChevronsUpDown className="opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
                  <Command>
                    <CommandInput placeholder={t("search")} />
                    <CommandList>
                      <CommandEmpty>{t("none")}</CommandEmpty>
                      {props.optional && (
                        <CommandItem
                          value={`__${t("none")}`}
                          onSelect={() => {
                            field.onChange(null);
                            setOpen(false);
                          }}
                        >
                          {t("none")}
                        </CommandItem>
                      )}
                      {options.map((o) => (
                        <CommandItem
                          key={o.value}
                          value={`${o.label} ${o.value}`}
                          onSelect={() => {
                            field.onChange(o.value);
                            setOpen(false);
                          }}
                        >
                          <Check className={o.value === field.value ? "opacity-100" : "opacity-0"} />
                          {o.label}
                        </CommandItem>
                      ))}
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            );
          }}
        />
      )}
    </Shell>
  );
}

export function SwitchField(props: FieldProps) {
  const { control } = useFormContext();
  return (
    <Shell {...props} horizontal>
      {(id) => (
        <Controller
          control={control}
          name={props.name}
          render={({ field }) => <Switch id={id} checked={!!field.value} onCheckedChange={field.onChange} />}
        />
      )}
    </Shell>
  );
}

/** A dialog holding one form, with Cancel and a submit button in the footer. */
export function FormDialog<TIn extends FieldValues, TOut extends FieldValues = TIn>({
  open,
  onOpenChange,
  title,
  description,
  form,
  onSubmit,
  submitLabel,
  pending,
  wide,
  extra,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  form: UseFormReturn<TIn, unknown, TOut>;
  onSubmit: SubmitHandler<TOut>;
  submitLabel?: string;
  pending?: boolean;
  wide?: boolean;
  /** A further action, at the start of the buttons: Delete, say. */
  extra?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("common");
  const id = useId();
  const readOnly = useReadOnly();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={wide ? "sm:max-w-2xl" : "sm:max-w-lg"}
        // Without a description, say so explicitly rather than leave Radix looking for one.
        {...(description ? {} : { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle>
            {title}
            {description && <Hint className="ms-1">{description}</Hint>}
          </DialogTitle>
          {description && <DialogDescription className="sr-only">{description}</DialogDescription>}
        </DialogHeader>
        <Form form={form} onSubmit={onSubmit} id={id} className="-mx-1 max-h-[65vh] overflow-y-auto px-1 py-1">
          <FieldGroup>{children}</FieldGroup>
        </Form>
        <DialogFooter>
          {extra && !readOnly && <div className="flex sm:me-auto">{extra}</div>}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {readOnly ? t("close") : t("cancel")}
          </Button>
          {!readOnly && (
            <Button type="submit" form={id} disabled={pending}>
              {submitLabel ?? t("save")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Several choices from a list, in a dropdown with a search box: each click adds or removes one, and
 * the list stays open while choosing. The field shows what is chosen as chips, each with its ×.
 * `render` may draw an option (a person with their photo, say). The value is the chosen values, in
 * the list's order.
 */
export function MultiComboboxField({
  options,
  placeholder,
  render,
  ...props
}: FieldProps & { options: Option[]; placeholder?: string; render?: (option: Option) => ReactNode }) {
  const t = useTranslations("common");
  const { control } = useFormContext();
  const [open, setOpen] = useState(false);
  return (
    <Shell {...props}>
      {(id, invalid) => (
        <Controller
          control={control}
          name={props.name}
          render={({ field }) => {
            const chosen: (string | number)[] = Array.isArray(field.value) ? field.value : [];
            const set = (next: (string | number)[]) => field.onChange(options.map((o) => o.value).filter((v) => next.includes(v)));
            const toggle = (value: string | number) => set(chosen.includes(value) ? chosen.filter((v) => v !== value) : [...chosen, value]);
            const picked = options.filter((o) => chosen.includes(o.value));
            return (
              <div className="space-y-2">
                <Popover modal open={open} onOpenChange={setOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      id={id}
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={open}
                      aria-invalid={invalid}
                      className="w-full justify-between font-normal"
                    >
                      <span className={picked.length ? "truncate" : "truncate text-muted-foreground"}>
                        {picked.length ? t("chosen", { count: picked.length }) : (placeholder ?? t("select"))}
                      </span>
                      <ChevronsUpDown className="opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
                    <Command>
                      <CommandInput placeholder={t("search")} />
                      <CommandList>
                        <CommandEmpty>{t("none")}</CommandEmpty>
                        {options.map((o) => (
                          <CommandItem key={o.value} value={`${o.label} ${o.value}`} onSelect={() => toggle(o.value)} aria-selected={chosen.includes(o.value)}>
                            <Check className={chosen.includes(o.value) ? "opacity-100" : "opacity-0"} />
                            {render ? render(o) : o.label}
                          </CommandItem>
                        ))}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                {picked.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label={props.label}>
                    {picked.map((o) => (
                      <li key={o.value} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/40 py-0.5 ps-1.5 pe-1 text-sm">
                        <span className="min-w-0 truncate">{render ? render(o) : o.label}</span>
                        <button
                          type="button"
                          onClick={() => toggle(o.value)}
                          className="inline-grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={t("removeChoice", { name: o.label })}
                        >
                          <X className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          }}
        />
      )}
    </Shell>
  );
}
