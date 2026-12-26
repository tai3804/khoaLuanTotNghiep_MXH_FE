/** Họ tên theo thứ tự Việt Nam: họ + tên đệm + tên. Trường nào trống thì bỏ qua. */
export const composeFullName = (p?: { lastName?: string | null; middleName?: string | null; firstName?: string | null } | null): string =>
  [p?.lastName, p?.middleName, p?.firstName]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' ');
