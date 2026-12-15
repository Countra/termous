import { useContext, useEffect, useId, useRef, useState } from 'react'
import { Alert, AutoComplete, Button, Modal } from 'antd'
import { ChevronDown, Folder, FolderKanban, FolderOpen, History, MessageSquarePlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentProject } from '#common/coding-workspace'
import { getTermousBridge } from '#shared/bridge'
import { customSelectStyles, modalSurfaceStyles, SelectControl } from '#shared/ui'
import { directoryKey, uniqueDirectories } from '../../model/sessionDirectories'
import { CodingAgentHost } from '../hostControls'
import styles from './CodingAgentSessionCreateDialog.module.scss'

interface Props {
  projects?: CodingAgentProject[]
  initialProjectId: string
  recent: string[]
  busy: boolean
  close: () => void
  start: (directory: string, projectId: string) => Promise<void>
}

export function CodingAgentSessionCreateDialog({ projects, initialProjectId, recent, busy, close, start }: Props) {
  const { t } = useTranslation(), id = useId()
  const host = useContext(CodingAgentHost)
  const available = projects?.filter(project => !host || host.createInProject(project.id))
  const allowUnassigned = !host || host.full
  const [projectId, setProjectId] = useState(initialProjectId)
  const project = available?.find(item => item.id === projectId)
  const unavailable = host?.create === false || (projectId ? !project : !allowUnassigned)
  const paths = (value?: CodingAgentProject) => value
    ? uniqueDirectories(host?.createDirectories?.(value.id) ?? value.directories.map(d => d.path)) : []
  const roots = paths(project)
  const [directory, setDirectory] = useState(() => roots.length === 1 ? roots[0] : '')
  const [search, setSearch] = useState('')
  const [pickError, setPickError] = useState('')
  const [picking, setPicking] = useState(false)
  const read = useRef(0)
  useEffect(() => () => { read.current++ }, [])
  const canBrowse = !!host || !!getTermousBridge()?.files?.pickDirectory
  const disabled = busy || unavailable || picking || !directory.trim()

  function changeDirectory(path: string) {
    // 切换项目、手动编辑或关闭后，迟到的目录选择结果不能覆盖当前输入。
    read.current++
    setPicking(false)
    setPickError('')
    setSearch('')
    setDirectory(path)
  }
  function changeProject(value: string) {
    if (value === projectId) return
    const next = paths(available?.find(item => item.id === value))
    setProjectId(value)
    changeDirectory(next.length === 1 ? next[0] : '')
  }
  async function browse() {
    if (busy || picking || unavailable) return
    const request = ++read.current
    setPicking(true)
    setPickError('')
    try {
      const result = await (host ? host.pick({ projectId, directory }) : getTermousBridge()?.files?.pickDirectory())
      if (request === read.current && result?.[0]) changeDirectory(result[0])
    } catch (error) {
      if (request === read.current) setPickError(error instanceof Error ? error.message : String(error))
    } finally {
      if (request === read.current) setPicking(false)
    }
  }

  const query = search.replace(/\\/g, '/').toLowerCase()
  const current = directoryKey(directory)
  function options(paths: string[], Icon: typeof Folder) {
    return paths.filter(path => (!directory || directoryKey(path) !== current)
      && path.replace(/\\/g, '/').toLowerCase().includes(query)).map(path => {
      const name = path.replace(/[\\/]+$/, '')
      const split = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1
      return { value: path, title: path, label: <span className={styles.path}>
        <Icon size={15} aria-hidden="true" />
        <span>{path.slice(0, split)}</span><strong>{path.slice(split)}</strong>
      </span> }
    })
  }
  const folders = options(roots, Folder)
  const history = options(host ? [] : uniqueDirectories(recent, roots), History)
  const groups = [
    ...(folders.length ? [{ label: t('codingAgent.projectDirectories'), options: folders }] : []),
    ...(history.length ? [{ label: t('codingAgent.recentDirectories'), options: history }] : []),
  ]

  return <Modal open centered width={540} rootClassName={modalSurfaceStyles.root} className={styles.dialog}
    classNames={{ container: styles.container, header: styles.header, body: styles.body, footer: styles.footer }}
    title={<span className={styles.title}><MessageSquarePlus size={18} aria-hidden="true" />{t('codingAgent.newSession')}</span>}
    okText={t('codingAgent.createSession')} cancelText={t('codingAgent.cancel')} confirmLoading={busy}
    onOk={() => { if (!disabled) void start(directory, projectId) }} okButtonProps={{ disabled }}
    onCancel={close} closable={!busy} mask={{ closable: !busy }} keyboard={!busy} cancelButtonProps={{ disabled: busy }}>
    {projects && (!!available?.length || unavailable) && <div className={styles.field}>
      <label htmlFor={id + '-project'}>{t('codingAgent.sessionProject')}</label>
      <SelectControl id={id + '-project'} value={unavailable ? undefined : projectId} disabled={busy}
        prefix={<FolderKanban size={16} aria-hidden="true" />} onChange={changeProject}
        showSearch={{ optionFilterProp: 'label' }} options={[
          ...(allowUnassigned ? [{ value: '', label: t('codingAgent.noProject') }] : []),
          ...(available ?? []).map(item => ({ label: item.name, value: item.id })),
        ]} />
    </div>}
    <div className={styles.field}>
      <label htmlFor={id + '-directory'}>{t('codingAgent.directory')}</label>
      <div className={styles.location}>
        <AutoComplete id={id + '-directory'} title={directory} className={customSelectStyles.select} disabled={busy || unavailable}
          classNames={{ popup: { root: customSelectStyles['select-popup'] } }} value={directory}
          options={groups} virtual={false} listHeight={228} defaultActiveFirstOption={false}
          prefix={<Folder size={16} aria-hidden="true" />} suffix={groups.length ? <ChevronDown size={15} aria-hidden="true" /> : null}
          placeholder={t(groups.length ? 'codingAgent.directoryChoice' : 'codingAgent.directoryInput')}
          showSearch={{ filterOption: false, onSearch: setSearch }} onOpenChange={open => { if (!open) setSearch('') }}
          onChange={changeDirectory} />
        {canBrowse && <Button icon={<FolderOpen size={16} aria-hidden="true" />} aria-label={t('codingAgent.chooseDirectory')}
          onClick={() => void browse()} loading={picking} disabled={busy || unavailable}>
          <span className={styles['browse-label']}>{t('codingAgent.browseDirectory')}</span>
        </Button>}
      </div>
    </div>
    {(unavailable || pickError) && <Alert type="warning" showIcon title={unavailable ? t('codingAgent.projectUnavailable') : pickError} />}
  </Modal>
}
