import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Heading2,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Strikethrough,
  Underline,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui/menu';
import { normaliseLink } from '@/lib/sanitize';
import { cn } from '@/lib/utils';

export interface NoteEditorProps {
  initialHtml?: string;
  placeholder?: string;
  submitLabel: string;
  submitting?: boolean;
  autoFocus?: boolean;
  /** Return true when the note was saved, to clear the editor. */
  onSubmit: (html: string) => Promise<boolean> | boolean;
  onCancel?: () => void;
  /** Extra controls left of the buttons (e.g. a pin toggle). */
  extra?: ReactNode;
}

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.userAgent);

/** Links may only use http(s) or mailto; anything else (javascript:, data:) is refused. */
const SAFE_SCHEME = /^(?:https?:|mailto:)/i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function ToolButton({
  label,
  shortcut,
  active,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip content={shortcut ? `${label} · ${shortcut}` : label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn(
          'flex size-7 items-center justify-center rounded-md transition-colors [&_svg]:size-3.5',
          active ? 'bg-primary-soft text-primary' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function LinkButton({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setOpen(false);
      return;
    }
    const href = normaliseLink(value);
    if (!href) {
      setError('Use a web address (https://…) or an email address');
      return;
    }
    const chain = editor.chain().focus().extendMarkRange('link');
    if (editor.state.selection.empty && !active) {
      chain
        .insertContent({ type: 'text', text: value.trim(), marks: [{ type: 'link', attrs: { href } }] })
        .run();
    } else {
      chain.setLink({ href }).run();
    }
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setValue((editor.getAttributes('link').href as string | undefined) ?? '');
          setError(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Link"
          aria-pressed={active}
          onMouseDown={(e) => e.preventDefault()}
          className={cn(
            'flex size-7 items-center justify-center rounded-md transition-colors [&_svg]:size-3.5',
            active ? 'bg-primary-soft text-primary' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
          )}
        >
          <LinkIcon />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <form onSubmit={apply} className="space-y-2">
          <Input
            autoFocus
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            placeholder="acme.com or name@acme.com"
            aria-label="Link address"
            aria-invalid={!!error}
          />
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex justify-end gap-1.5">
            {active && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  editor.chain().focus().extendMarkRange('link').unsetLink().run();
                  setOpen(false);
                }}
              >
                Remove
              </Button>
            )}
            <Button type="submit" size="xs">
              {active ? 'Update link' : 'Add link'}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Rich-text note composer (Tiptap). Loaded lazily so the editor is its own chunk. */
export default function NoteEditor({
  initialHtml = '',
  placeholder = 'Write a note…',
  submitLabel,
  submitting,
  autoFocus,
  onSubmit,
  onCancel,
  extra,
}: NoteEditorProps) {
  const submitRef = useRef<() => void>(() => {});

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          isAllowedUri: (url, ctx) =>
            ctx.defaultValidate(url) && (SAFE_SCHEME.test(url) || !ANY_SCHEME.test(url)),
          HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
        },
      }),
    ],
    content: initialHtml,
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        class: 'note-content min-h-20 px-3.5 py-3 outline-none',
        'aria-label': placeholder,
        'aria-multiline': 'true',
        role: 'textbox',
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          submitRef.current();
          return true;
        }
        return false;
      },
    },
  });

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      empty: e.isEmpty,
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      heading: e.isActive('heading', { level: 2 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      code: e.isActive('code'),
      link: e.isActive('link'),
    }),
  });

  useEffect(() => {
    submitRef.current = () => {
      if (!editor || editor.isEmpty || submitting) return;
      void Promise.resolve(onSubmit(editor.getHTML())).then((saved) => {
        if (saved) editor.commands.clearContent(true);
      });
    };
  });

  const mod = isMac ? '⌘' : 'Ctrl';
  const chain = () => editor.chain().focus();

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-soft transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
      <div
        role="toolbar"
        aria-label="Formatting"
        className="flex flex-wrap items-center gap-0.5 border-b border-border bg-surface-2/40 px-1.5 py-1"
      >
        <ToolButton
          label="Bold"
          shortcut={`${mod}+B`}
          active={state.bold}
          onClick={() => chain().toggleBold().run()}
        >
          <Bold />
        </ToolButton>
        <ToolButton
          label="Italic"
          shortcut={`${mod}+I`}
          active={state.italic}
          onClick={() => chain().toggleItalic().run()}
        >
          <Italic />
        </ToolButton>
        <ToolButton
          label="Underline"
          shortcut={`${mod}+U`}
          active={state.underline}
          onClick={() => chain().toggleUnderline().run()}
        >
          <Underline />
        </ToolButton>
        <ToolButton label="Strikethrough" active={state.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough />
        </ToolButton>
        <span className="mx-1 h-4 w-px bg-border" aria-hidden />
        <ToolButton
          label="Heading"
          active={state.heading}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 />
        </ToolButton>
        <ToolButton
          label="Bulleted list"
          active={state.bullet}
          onClick={() => chain().toggleBulletList().run()}
        >
          <List />
        </ToolButton>
        <ToolButton
          label="Numbered list"
          active={state.ordered}
          onClick={() => chain().toggleOrderedList().run()}
        >
          <ListOrdered />
        </ToolButton>
        <ToolButton label="Quote" active={state.quote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote />
        </ToolButton>
        <ToolButton label="Code" active={state.code} onClick={() => chain().toggleCode().run()}>
          <Code />
        </ToolButton>
        <LinkButton editor={editor} active={state.link} />
      </div>

      <div className="relative">
        {state.empty && (
          <span className="pointer-events-none absolute top-3 left-3.5 text-sm text-fg-subtle" aria-hidden>
            {placeholder}
          </span>
        )}
        <EditorContent editor={editor} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
        <div className="flex items-center gap-2">{extra}</div>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1 text-[11px] text-fg-subtle sm:flex">
            <Kbd>{mod}</Kbd>
            <Kbd>↵</Kbd>
          </span>
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
          )}
          <Button size="sm" loading={submitting} disabled={state.empty} onClick={() => submitRef.current()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
