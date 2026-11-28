import { Button, Modal } from 'antd'
import { useTranslation } from 'react-i18next'

export function NoteExitDialog({ saveAsCopy, onSave, onDiscard, onCancel }: {
  saveAsCopy: boolean
  onSave: () => void
  onDiscard: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  return <Modal open centered width={460} zIndex={3600} closable={false} title={t('notes.exitTitle')}
    okText={t(saveAsCopy ? 'notes.saveCopyAndExit' : 'notes.saveAndExit')} cancelText={t('notes.keepEditing')}
    onOk={onSave} onCancel={onCancel} footer={(_, { OkBtn, CancelBtn }) => <>
      <Button type="text" danger onClick={onDiscard}>{t('notes.discardChanges')}</Button>
      <CancelBtn />
      <OkBtn />
    </>}>
    {t('notes.exitDescription')}
  </Modal>
}
