import { Button, ConfigProvider, Input, Tooltip, Tree, type ThemeConfig } from 'antd'
import { AppWindow, Box, ChevronRight, ChevronsDownUp, ChevronsUpDown, Layers, ListTree, MousePointer2, Search, SquareCheck, TextCursorInput, Type, type LucideIcon } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { ElementInspection } from '#entities/desktop-workflow'
import { uiStyles } from '#shared/ui'
import { buildControlTree, controlAncestors, type ControlTreeItem } from '../../../model/elements/controlTree'
import styles from './ElementControlTree.module.scss'
import workspace from './WorkflowElements.module.scss'

const switcherSize = 24
const rowContentHeight = 30
const rowSpacing = 4
const treeRootStyle = { background: 'transparent', '--control-tree-guide-center': `${switcherSize / 2}px` } as CSSProperties

const treeTheme: ThemeConfig = {
  components: {
    Tree: {
      // Ant Tree 的虚拟行高为 titleHeight + paddingXS / 2，与行内上下边距对齐。
      titleHeight: rowContentHeight, paddingXS: rowSpacing * 2, switcherSize, indentSize: 18,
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
  reveal?: { index: number; source?: 'image' | 'search' }
  busy: boolean
  onSelect: (index?: number, source?: 'search') => void
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLDivElement>(null)
  const treeRef = useRef<ComponentRef<typeof Tree>>(null)
  const lastReveal = useRef<typeof reveal>(undefined)
  const lastScroll = useRef<typeof reveal>(undefined)
  const [height, setHeight] = useState((rowContentHeight + rowSpacing) * 8)
  const [query, setQuery] = useState('')
  const filter = query.trim().toLocaleLowerCase()
  const unnamed = t('desktopWorkflow.elements.unnamed')
  const tree = useMemo(() => buildControlTree(inspection.nodes, filter, unnamed), [inspection.nodes, filter, unnamed])
  const [expanded, setExpanded] = useState(() => tree.roots.filter(root => root.children.length).map(root => root.key))
  const [searchExpanded, setSearchExpanded] = useState<number[]>()
  const expandedKeys = filter ? searchExpanded ?? tree.branches : expanded
  const expandedSet = useMemo(() => new Set(expandedKeys), [expandedKeys])
  const expand = filter ? setSearchExpanded : setExpanded
  const changeQuery = (value: string) => { setQuery(value); setSearchExpanded(undefined) }

  useLayoutEffect(() => {
    const viewport = list.current
    if (!viewport) return
    const measure = () => {
      if (viewport.clientHeight > 0) setHeight(viewport.clientHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (!reveal || lastReveal.current === reveal) return
    lastReveal.current = reveal
    const ancestors = controlAncestors(inspection.nodes, reveal.index)
    if (reveal.source === 'image') setExpanded(keys => withAncestors(keys, ancestors))
    if (!filter) return
    if (tree.visible[reveal.index]) setSearchExpanded(keys => withAncestors(keys ?? tree.branches, ancestors))
    else {
      setQuery('')
      setSearchExpanded(undefined)
    }
  }, [filter, inspection.nodes, reveal, tree])

  useLayoutEffect(() => {
    if (!reveal || lastScroll.current === reveal || !tree.visible[reveal.index]) return
    if (!controlAncestors(inspection.nodes, reveal.index).every(key => expandedSet.has(key))) return
    const frame = requestAnimationFrame(() => {
      // 目标行可能仍在视区外，由虚拟树按键滚动定位。
      const instance = treeRef.current
      if (!instance) return
      instance.scrollTo({ key: reveal.index, align: 'auto' })
      lastScroll.current = reveal
    })
    return () => cancelAnimationFrame(frame)
  }, [expandedSet, inspection.nodes, reveal, tree])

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
            onSelect(tree.firstMatch, 'search')
          }
        }} />
      <Tooltip title={expandAll} trigger={['hover', 'focus']}>
        <Button size="small" type="text" icon={<ChevronsUpDown size={15} />} aria-label={expandAll}
          disabled={busy || tree.branches.every(key => expandedSet.has(key))} onClick={() => expand(tree.branches)} />
      </Tooltip>
      <Tooltip title={collapseAll} trigger={['hover', 'focus']}>
        <Button size="small" type="text" icon={<ChevronsDownUp size={15} />} aria-label={collapseAll}
          disabled={busy || !expandedKeys.length} onClick={() => expand([])} />
      </Tooltip>
    </div>}
    <div className={styles.list} ref={list}>
      {tree.roots.length ? <ConfigProvider theme={treeTheme}>
        <Tree<ControlTreeItem> ref={treeRef} aria-label={t('desktopWorkflow.elements.tree')} virtual height={height} blockNode motion={false}
          switcherIcon={({ expanded: open }) => <ChevronRight size={14} aria-hidden data-expanded={open} />}
          classNames={{ root: styles.tree, item: styles.row, itemSwitcher: styles.switcher }}
          styles={{ root: treeRootStyle }}
          treeData={tree.roots} disabled={busy} expandedKeys={expandedKeys} selectedKeys={selected === undefined ? [] : [selected]}
          onExpand={keys => expand(keys.map(Number))} onSelect={keys => onSelect(keys.length ? Number(keys[0]) : undefined)}
          titleRender={({ key, children }) => {
            const node = inspection.nodes[key]
            const name = node.name || unnamed
            const Icon = roleIcons.get(node.role) ?? (children.length ? Layers : Box)
            return <span className={styles.node}>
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
