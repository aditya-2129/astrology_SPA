"use client";

/** The fields of a page, English and Hindi side by side, made from the server's description. */
import { useState, type ReactNode } from "react";
import type { SiteField } from "@arthaveda/admin/contract";
import {
  LANGS,
  LANG_NAMES,
  addEntry,
  choiceName,
  emptyEntry,
  fieldId,
  fieldName,
  moveEntry,
  pathText,
  removeEntry,
  setBoth,
  setText,
  valueAt,
  type Fields,
  type LinkOption,
  type Path,
  type Words,
} from "@/lib/site-form";
import { Button, Check, Field, inputClass } from "./ui";

export interface Editing {
  readonly words: Words;
  readonly change: (words: Words) => void;
  readonly errors: Readonly<Record<string, string>>;
  readonly links: readonly LinkOption[];
}

function Choose({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly LinkOption[];
  onChange: (value: string) => void;
}) {
  const known = options.some((option) => option.value === value);
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="font-semibold">{label}</span>
      <select className={inputClass()} value={value} onChange={(e) => onChange(e.target.value)}>
        {known ? null : <option value={value}>{value} (not known)</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Moves and removes one entry of a list, in both languages at once. */
export function EntryButtons({
  name,
  at,
  count,
  least,
  onMove,
  onRemove,
}: {
  name: string;
  at: number;
  count: number;
  least: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const [asks, setAsks] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {at > 0 ? (
        <Button aria-label={`Move up, ${name}`} onClick={() => onMove(at - 1)}>
          Move up
        </Button>
      ) : null}
      {at < count - 1 ? (
        <Button aria-label={`Move down, ${name}`} onClick={() => onMove(at + 1)}>
          Move down
        </Button>
      ) : null}
      {count > least ? (
        asks ? (
          <>
            <Button
              kind="danger"
              aria-label={`Yes, remove, ${name}`}
              onClick={() => {
                setAsks(false);
                onRemove();
              }}
            >
              Yes, remove
            </Button>
            <Button autoFocus aria-label={`Keep, ${name}`} onClick={() => setAsks(false)}>
              Keep
            </Button>
          </>
        ) : (
          <Button aria-label={`Remove, ${name}`} onClick={() => setAsks(true)}>
            Remove
          </Button>
        )
      ) : null}
    </div>
  );
}

function TextPair({
  editing,
  path,
  label,
  max,
  isOptional = false,
}: {
  editing: Editing;
  path: Path;
  label: string;
  max: number;
  isOptional?: boolean;
}) {
  const { words, change, errors } = editing;
  return (
    <div className="grid min-w-0 gap-3 md:grid-cols-2">
      {LANGS.map((language) => {
        const id = fieldId(language, path);
        return (
          <Field
            key={language}
            id={id}
            lang={language}
            label={`${label} (${LANG_NAMES[language]}${isOptional ? ", if needed" : ""})`}
            multiline={max > 120}
            value={String(valueAt(words[language], path) ?? "")}
            error={errors[id]}
            onChange={(e) => change(setText(words, language, path, e.target.value))}
          />
        );
      })}
    </div>
  );
}

function List({
  editing,
  path,
  name,
  most,
  least,
  entry,
  children,
}: {
  editing: Editing;
  path: Path;
  name: string;
  most: number;
  least: number;
  entry: () => unknown;
  children: (at: number) => ReactNode;
}) {
  const { words, change } = editing;
  const count = ((valueAt(words.en, path) as unknown[] | undefined) ?? []).length;
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 border-l-2 border-border pl-3">
      <legend className="font-semibold">{name}</legend>
      {Array.from({ length: count }, (_, at) => (
        <fieldset key={at} className="flex min-w-0 flex-col gap-3">
          <legend className="text-sm font-semibold text-muted-foreground">
            {at + 1} of {count}
          </legend>
          {children(at)}
          <EntryButtons
            name={`${name} ${at + 1}`}
            at={at}
            count={count}
            least={least}
            onMove={(to) => change(moveEntry(words, path, at, to))}
            onRemove={() => change(removeEntry(words, path, at))}
          />
        </fieldset>
      ))}
      {count < most ? (
        <Button
          className="self-start"
          aria-label={`Add one, ${name}`}
          data-add={pathText(path)}
          onClick={() => change(addEntry(words, path, entry()))}
        >
          Add one
        </Button>
      ) : null}
    </fieldset>
  );
}

function OneField({ editing, path, field }: { editing: Editing; path: Path; field: SiteField }) {
  const { words, change, links } = editing;
  const label = fieldName(path);
  const now = valueAt(words.en, path);
  switch (field.kind) {
    case "text":
      return (
        <TextPair
          editing={editing}
          path={path}
          label={label}
          max={field.max}
          isOptional={field.optional === true}
        />
      );
    case "yes":
      return (
        <Check
          label={label}
          checked={now === true}
          onChange={(e) => change(setBoth(words, path, () => e.target.checked))}
        />
      );
    case "link":
    case "choice":
      return (
        <Choose
          label={label}
          value={String(now ?? "")}
          options={
            field.kind === "link"
              ? links
              : [...(field.optional ? [""] : []), ...field.options].map((value) => ({
                  value,
                  name: choiceName(value),
                }))
          }
          onChange={(value) => change(setBoth(words, path, () => value))}
        />
      );
    case "lines":
      return (
        <List
          editing={editing}
          path={path}
          name={label}
          most={field.most}
          least={field.least}
          entry={() => ""}
        >
          {(at) => <TextPair editing={editing} path={[...path, at]} label="Text" max={field.max} />}
        </List>
      );
    case "items":
      return (
        <List
          editing={editing}
          path={path}
          name={label}
          most={field.most}
          least={field.least}
          entry={() => emptyEntry(field.fields)}
        >
          {(at) => <FieldGroup editing={editing} path={[...path, at]} fields={field.fields} />}
        </List>
      );
  }
}

export function FieldGroup({
  editing,
  path,
  fields,
}: {
  editing: Editing;
  path: Path;
  fields: Fields;
}) {
  return (
    <>
      {Object.entries(fields).map(([name, field]) => (
        <OneField key={name} editing={editing} path={[...path, name]} field={field} />
      ))}
    </>
  );
}
