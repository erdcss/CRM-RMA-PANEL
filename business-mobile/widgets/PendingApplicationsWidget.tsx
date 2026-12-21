import {Text, VStack} from "@expo/ui/swift-ui";
import {containerBackground, background, font, foregroundStyle, padding, lineLimit, minimumScaleFactor, monospacedDigit, multilineTextAlignment, widgetURL, privacySensitive} from "@expo/ui/swift-ui/modifiers";
import {createWidget} from "expo-widgets";
type Props = {count: number | null; scheme: string};

const PendingApplications = (props: Props) => {
  'widget';
  const count = typeof props.count === "number" && props.count >= 0 ? String(props.count) : "–";
  const scheme = props.scheme === "caliskanbusiness-dev" ? "caliskanbusiness-dev" : "caliskanbusiness";
  return (
    <VStack spacing={4} modifiers={[padding({all:10}),background("#000000"),containerBackground("#000000","widget"),widgetURL(scheme + "://pending-applications")]}>
      <Text modifiers={[font({size:76,weight:"bold"}),foregroundStyle("#FFFFFF"),monospacedDigit(),lineLimit(1),minimumScaleFactor(0.35),privacySensitive()]}>{count}</Text>
      <Text modifiers={[font({size:12,weight:"medium"}),foregroundStyle("#FFFFFF"),multilineTextAlignment("center"),lineLimit(2),minimumScaleFactor(0.75)]}>Bekleyen Başvurular</Text>
    </VStack>
  );
};
export default createWidget("PendingApplicationsWidget",PendingApplications);
