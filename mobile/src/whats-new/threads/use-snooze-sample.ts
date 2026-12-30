import { useMemo } from 'react'
import { threadSnoozeChoices } from '../../../../src/shared/threads/thread-snooze-choices'
import { snoozeChoiceLabel } from '../../agents/threads/ThreadSnoozeSheet'
import { formatPhoneSnoozeTime } from '../../bots/items/bot-item-snooze-time'
import { intlLocaleFor } from '../../i18n/ui-intl-locale'
import { useMobileTranslation, useMobileUiLocale } from '../../i18n/use-mobile-translation'
import { drawnAt } from './sample-threads'

/** The snooze sheet's own times, as they read right now, and what picking Tomorrow says. */
export function useSnoozeSample() {
  const t = useMobileTranslation()
  const locale = intlLocaleFor(useMobileUiLocale())
  return useMemo(() => {
    const now = new Date(drawnAt)
    const choices = threadSnoozeChoices(now)
      // Four fit, and on some days there is no Next week.
      .slice(-4)
      .map(({ id, until }) => ({
        id,
        label: snoozeChoiceLabel(id, t),
        until: formatPhoneSnoozeTime(until(now), drawnAt, locale)
      }))
    const tomorrow = choices.find(({ id }) => id === 'tomorrow')
    return {
      choices,
      confirmation: t('agents.threads.snoozedUntil', 'Snoozed until {{when}}', {
        when: tomorrow?.until ?? ''
      })
    }
  }, [t, locale])
}
