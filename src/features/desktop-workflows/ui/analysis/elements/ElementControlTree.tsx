import { Button, ConfigProvider, Input, Tooltip, Tree, type ThemeConfig } from 'antd'
import { AppWindow, Box, ChevronRight, ChevronsDownUp, ChevronsUpDown, Layers, ListTree, MousePointer2, Search, SquareCheck, TextCursorInput, Type, type LucideIcon } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { ElementInspection } from '#entities/desktop-workflow'
import { uiStyles } from '#shared/ui'
import { buildControlTree, controlAncestors, type ControlTreeItem } from '../../../model/elements/controlTree'
import styles from './ElementControlTree.module.scss'
import workspace from './WorkflowElements.module.scss'

const switcherSize = 24
const treeRootStyle = { background: 'transparent', '--control-tree-guide-center': `${switcherSize / 2}px` } as CSSProperties

const treeTheme: ThemeConfig = {
  components: {
    Tree: {
      titleHeight: 34, switcherSize, indentSize: 18,
      nodeHoverBg: 'transparent', nodeSelectedBg: 'transparent', controlItemBgHover: 'transparent', controlItemBgActiveDisabled: 'transparent',
      nodeSelectedColor: 'var(--text-primary)', nodeHoverColor: 'var(--text-primary)',
    },
  },
}

const roleIcons = new Map<string, LucideIcon>([
  ['window', AppWindow], ['group', Layers], ['button', MousePointer2], ['textfield', TextCursorInput],
  ['statictext', Type], ['text', Type], ['checkbox', SquareCheck],
])

function withAncestors(keys: number[], ancestors: number[]) {
  return ancestors.every(key => keys.includes(key)) ? keys : [...new Set([...keys, ...ancestors])]
}

export function ElementControlTree({ inspection, selected, reveal, busy, onSelect }: {
  inspection: ElementInspection
  selected?: number
  reveal?: { index: number }
  busy: boolean
  onSelect: (index?: number) => void
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLDivElement>(null)
  const lastReveal = useRef<typeof reveal>(undefined)
  const [query, setQuery] = useState('')
  const filter = query.trim().toLocaleLowerCase()
  const unnamed = t('desktopWorkflow.elements.unnamed')
  const tree = useMemo(() => buildControlTree(inspection.nodes, filter, unnamed), [inspection.nodes, filter, unnamed])
  const [expanded, setExpanded] = useState(() => tree.roots.filter(root => root.children.length).map(root => root.key))
  const [searchExpanded, setSearchExpanded] = useState<number[]>()
  const expandedKeys = filter ? searchExpanded ?? tree.branches : expanded
  const expand = filter ? setSearchExpanded : setExpanded
  const changeQuery = (value: string) => { setQuery(value); setSearchExpanded(undefined) }

  useLayoutEffect(() => {
    if (!reveal || lastReveal.current === reveal) return
    lastReveal.current = reveal
    const ancestors = controlAncestors(inspection.nodes, reveal.index)
    setExpanded(keys => withAncestors(keys, ancestors))
    if (!filter) return
    if (tree.visible[reveal.index]) setSearchExpanded(keys => withAncestors(keys ?? tree.branches, ancestors))
    else {
      setQuery('')
      setSearchExpanded(undefined)
    }
  }, [filter, inspection.nodes, reveal, tree])

  useLayoutEffect(() => {
    if (!reveal) return
    const frame = requestAnimationFrame(() => {
      const scroll = list.current
      const row = scroll?.querySelector(`[data-control-tree-index="${reveal.index}"]`)
      if (!scroll || !row) return
      // 只滚动树列表，维持预览与详情的位置。
      const viewport = scroll.getBoundingClientRect()
      const bounds = row.getBoundingClientRect()
      if (bounds.top < viewport.top) scroll.scrollTop -= viewport.top - bounds.top
      else if (bounds.bottom > viewport.bottom) scroll.scrollTop += bounds.bottom - viewport.bottom
    })
    return () => cancelAnimationFrame(frame)
  }, [expandedKeys, filter, reveal])

  const label = t('desktopWorkflow.elements.searchControls')
  const expandAll = t('desktopWorkflow.expandAll')
  const collapseAll = t('desktopWorkflow.collapseAll')
  return <>
    <header className={workspace.heading}>
      <ListTree size={16} aria-hidden />
      <strong>{t('desktopWorkflow.elements.tree')}</strong>
      <small aria-live="polite">{filter ? t('desktopWorkflow.elements.controlMatches', { count: tree.matches })
        : t('desktopWorkflow.elements.controlCount', { count: inspection.nodes.length })}</small>
    </header>
    {inspection.nodes.length > 0 && <div className={styles.tools}>
      <Input size="small" allowClear variant="borderless" prefix={<Search size={14} aria-hidden />}
        className={`${uiStyles['search-input']} ${uiStyles['compact-search-input']} ${styles.search}`}
        aria-label={label} placeholder={label} value={query} disabled={busy} onChange={event => changeQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape' && query) {
            event.preventDefault()
            event.stopPropagation()
            changeQuery('')
          } else if (event.key === 'Enter' && filter && tree.firstMatch >= 0) {
            event.preventDefault()
            setSearchExpanded(keys => withAncestors(keys ?? tree.branches, controlAncestors(inspection.nodes, tree.firstMatch)))
            onSelect(tree.firstMatch)
          }
        }} />
      <Tooltip title={expandAll} trigger={['hover', 'focus']}>
        <Button size="small" type="text" icon={<ChevronsUpDown size={15} />} aria-label={expandAll}
          disabled={busy || tree.branches.every(key => expandedKeys.includes(key))} onClick={() => expand(tree.branches)} />
      </Tooltip>
      <Tooltip title={collapseAll} trigger={['hover', 'focus']}>
        <Button size="small" type="text" icon={<ChevronsDownUp size={15} />} aria-label={collapseAll}
          disabled={busy || !expandedKeys.length} onClick={() => expand([])} />
      </Tooltip>
    </div>}
    <div className={styles.list} ref={list}>
      {tree.roots.length ? <ConfigProvider theme={treeTheme}>
        <Tree<ControlTreeItem> aria-label={t('desktopWorkflow.elements.tree')} blockNode motion={false}
          switcherIcon={({ expanded: open }) => <ChevronRight size={14} aria-hidden data-expanded={open} />}
          classNames={{ root: styles.tree, item: styles.row, itemSwitcher: styles.switcher }}
          styles={{ root: treeRootStyle }}
          treeData={tree.roots} disabled={busy} expandedKeys={expandedKeys} selectedKeys={selected === undefined ? [] : [selected]}
          onExpand={keys => expand(keys.map(Number))} onSelect={keys => onSelect(keys.length ? Number(keys[0]) : undefined)}
          titleRender={({ key, children }) => {
            const node = inspection.nodes[key]
            const name = node.name || unnamed
            const Icon = roleIcons.get(node.role) ?? (children.length ? Layers : Box)
            return <span className={styles.node} data-control-tree-index={key}>
              <Icon size={14} strokeWidth={1.75} aria-hidden />
              <span className={styles.name} title={name}>{name}</span>
              <small className={styles.role} title={node.role}>{node.role}</small>
            </span>
          }} />
      </ConfigProvider> : <div className={styles.empty}>{t(filter ? 'desktopWorkflow.elements.noControlMatches' : 'desktopWorkflow.elements.noControls')}</div>}
    </div>
    {inspection.truncated && <small className={styles.hint}>{t('desktopWorkflow.elements.treeLimited')}</small>}
  </>
}
