export const slugify = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100) || 'item';

/** escapes % and _ so user input is matched literally inside LIKE */
export const likeEscape = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);
