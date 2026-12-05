import styles from './Notification.module.scss'

export const termousNotificationClassName = styles.notice

export const termousNotificationClassNames = {
  list: styles.list,
  listContent: styles.stack,
  root: termousNotificationClassName,
  wrapper: styles.content,
  section: styles.section,
  icon: styles.icon,
  title: styles.title,
  description: styles.description,
  actions: styles.actions,
  close: styles.close,
  progress: styles.progress,
}
