import { View } from 'react-native'
import type { AgentListRow } from '../../agents/agent-list-rows'
import { agentRowGlyph } from '../../agents/agent-row-glyph'
import { agentRowSlot } from '../../agents/agent-row-slot'
import { MobileAgentSimpleRowContent } from '../../agents/MobileAgentSimpleRowContent'
import { AgentSpinner } from '../../agents/presentation/AgentSpinner'
import { homeListStylesSheet } from '../../home/home-list-styles'
import { useThemedStyles } from '../../theme/themed-styles'

const noWorkers = () => {}

/** A Threads row as the list draws it, without its press, menu and swipe. */
export function SampleThreadRow({ row }: { row: AgentListRow }) {
  const styles = useThemedStyles(homeListStylesSheet)
  const slot = agentRowSlot(row)
  return (
    <View style={styles.row}>
      <View style={styles.status}>
        <AgentSpinner status={agentRowGlyph(row, true, slot)} largeQuestion />
      </View>
      <MobileAgentSimpleRowContent
        row={row}
        footer="workspace"
        onToggleWorkers={noWorkers}
        computer={null}
        slot={slot}
      />
    </View>
  )
}
