// What a page can hold. Without any look of its own, so the checks can use it too.
import { Extension } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';

export const lowlight = createLowlight(common);
export const safe = (href) => /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(String(href || '').trim());
// Only pictures of Qowdi itself are loaded: one from elsewhere would tell its owner that you opened the page.
export const ours = (src) => /^\/api\/files\/[\w-]+$/.test(String(src || ''));
export const Picture = Image.extend({ addAttributes() { return { src: { default: null }, alt: { default: null }, title: { default: null } }; } });
const one = { content: 'paragraph+' };
export const kit = ({ picture = Picture, code = CodeBlockLowlight } = {}) => [
  StarterKit.configure({ underline: false, codeBlock: false, trailingNode: { notAfter: ['paragraph'] }, dropcursor: { width: 2, color: 'currentColor' }, link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https', isAllowedUri: (url) => safe(url) || /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(url), HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
  code.configure({ lowlight, defaultLanguage: null }), TaskList, TaskItem.configure({ nested: true }),
  Table.configure({ resizable: false }), TableRow, TableHeader.extend(one), TableCell.extend(one), picture.configure({ inline: true }),
  Extension.create({ name: 'soft', addKeyboardShortcuts() { return { 'Mod-s': () => { this.options.save?.(); return true; } }; }, addOptions: () => ({ save: null }) }),
];
