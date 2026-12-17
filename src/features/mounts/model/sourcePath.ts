// 路径属于远端文件配置。空值表示根目录，保留目录名中的空格。
export function validMountSource(path: string) {
  if (!path || path === '/') return true
  return path.startsWith('/') && !/[\\\p{Cc}]/u.test(path)
    && path.slice(1).split('/').every(part => part !== '' && part !== '.' && part !== '..')
    && new TextEncoder().encode(path).length <= 4096
}
