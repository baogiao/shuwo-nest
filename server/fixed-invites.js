// 固定邀请码：gby 为管理员账号，pxj / mxc 为普通成员账号
export const FIXED_INVITES = [
  { code: 'gby', username: 'gby', nickname: 'gby', role: 'admin', avatar: '🐭', color: '#c8f560' },
  { code: 'pxj', username: 'pxj', nickname: 'pxj', role: 'member', avatar: '🦊', color: '#ffb454' },
  { code: 'mxc', username: 'mxc', nickname: 'mxc', role: 'member', avatar: '🐸', color: '#7ad7ff' }
];

export function normalizeInviteCode(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function findFixedInvite(raw) {
  const code = normalizeInviteCode(raw);
  return FIXED_INVITES.find((x) => x.code === code) || null;
}