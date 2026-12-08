import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Keyboard, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppearance } from '@/contexts/AppearanceContext';

type Props = {
  total: string;
  lineCount: number;
  discountAmount?: string;
  children: ReactNode;
  footer: ReactNode;
};

export function CheckoutSummaryDrawer({ total, lineCount, discountAmount, children, footer }: Props) {
  const { palette } = useAppearance();
  const { height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;
  const discountProgress = useRef(new Animated.Value(0)).current;
  const hasDiscount = discountAmount !== undefined;
  const maxBodyHeight = Math.max(100, Math.min(360, Math.floor(height * 0.39)));
  const bodyHeight = Math.min(maxBodyHeight, contentHeight || maxBodyHeight);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted) setReduceMotion(value);
    }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => setExpanded(false));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    progress.stopAnimation();
    if (reduceMotion) { progress.setValue(expanded ? 1 : 0); return; }
    const animation = Animated.timing(progress, {
      toValue: expanded ? 1 : 0, duration: expanded ? 300 : 240,
      easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [expanded, progress, reduceMotion]);
  useEffect(() => {
    discountProgress.stopAnimation();
    discountProgress.setValue(reduceMotion && hasDiscount ? 1 : 0);
    if (!hasDiscount || reduceMotion) return;
    const animation = Animated.timing(discountProgress, {
      toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [hasDiscount, discountProgress, reduceMotion]);

  const animatedHeight = useMemo(() => progress.interpolate({
    inputRange: [0, 1], outputRange: [0, bodyHeight],
  }), [progress, bodyHeight]);
  const rotation = progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });

  return (
    <View style={[styles.drawer, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      {hasDiscount ? (
        <Animated.View style={[styles.discount, {
          opacity: discountProgress,
          transform: [
            { translateY: discountProgress.interpolate({ inputRange: [0, 1], outputRange: [9, 0] }) },
            { scale: discountProgress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
          ],
        }]} accessibilityLabel={`Havale EFT yüzde 4 iskonto, ${discountAmount} tasarruf`} accessible>
          <Ionicons name="pricetag-outline" size={18} color="#166534" />
          <View style={styles.discountTextWrap}>
            <Text style={styles.discountTitle}>Havale / EFT · %4 iskonto</Text>
            <Text style={styles.discountText}>{discountAmount} tasarruf</Text>
          </View>
          <Ionicons name="checkmark-circle" size={20} color="#15803D" />
        </Animated.View>
      ) : null}
      <Pressable onPress={() => setExpanded(value => !value)}
        accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel={`Sipariş özeti, ${lineCount} ürün, ödenecek toplam ${total}`}
        accessibilityHint={expanded ? 'Özeti kapatır' : 'Ürün ve tutar detaylarını açar'}
        style={styles.toggle}>
        <View style={[styles.grip, { backgroundColor: palette.border }]} />
        <View style={styles.heading}>
          <View style={[styles.bag, { backgroundColor: palette.surfaceSecondary }]}>
            <Ionicons name="bag-handle-outline" size={20} color={palette.text} />
          </View>
          <View style={styles.headingText}>
            <Text style={[styles.title, { color: palette.text }]}>Sipariş Özeti</Text>
            <Text style={[styles.caption, { color: palette.textSecondary }]}>{lineCount} ürün · {expanded ? 'Gizle' : 'Detayları gör'}</Text>
          </View>
          <View style={styles.price}>
            <Text style={[styles.caption, { color: palette.textSecondary }]}>Ödenecek toplam</Text>
            <Text style={[styles.total, { color: palette.text }]}>{total}</Text>
          </View>
          <Animated.View style={{ transform: [{ rotate: rotation }] }}>
            <Ionicons name="chevron-up" size={19} color={palette.text} />
          </Animated.View>
        </View>
      </Pressable>
      <Animated.View style={{ height: animatedHeight, overflow: 'hidden', opacity: progress }}
        pointerEvents={expanded ? 'auto' : 'none'}
        accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}>
        <ScrollView style={{ height: maxBodyHeight, flexGrow: 0 }}
          contentContainerStyle={[styles.details, { borderTopColor: palette.border }]}
          onContentSizeChange={(_width, nextHeight) => setContentHeight(nextHeight)}
          nestedScrollEnabled keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
          {children}
        </ScrollView>
      </Animated.View>
      <View style={[styles.footer, { borderTopColor: palette.border }]}>{footer}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: {
    flexShrink: 0, borderTopWidth: 1, borderLeftWidth: 1, borderRightWidth: 1,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 14, paddingTop: 8,
    shadowColor: '#000000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.12,
    shadowRadius: 14, elevation: 12,
  },
  discount: {
    flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#E8F7ED',
    borderColor: '#B5E5C3', borderWidth: 1, borderRadius: 12,
    paddingHorizontal: 11, paddingVertical: 8, marginBottom: 4,
  },
  discountTextWrap: { flex: 1, minWidth: 0 },
  discountTitle: { color: '#166534', fontSize: 13 },
  discountText: { color: '#166534', fontSize: 11 },
  toggle: { paddingBottom: 10, paddingTop: 3 },
  grip: { width: 34, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  bag: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  headingText: { flex: 1, minWidth: 0 },
  title: { fontSize: 14 },
  caption: { fontSize: 10 },
  price: { alignItems: 'flex-end', flexShrink: 1 },
  total: { fontSize: 17 },
  details: { borderTopWidth: 1, paddingTop: 12, paddingBottom: 12 },
  footer: { borderTopWidth: 1, paddingTop: 10, paddingBottom: 8, gap: 5 },
});
