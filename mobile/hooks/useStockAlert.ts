import { useState } from 'react';
import { Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { appAlert } from '@/lib/appAlert';
import type { B2BProduct } from '@/lib/api';
import { registerB2BPush } from '@/lib/push';
import { useStockAlertMark } from '@/lib/product-marks';

/** "Stok Gelince Haber Ver", shared by the product card and the product page. */
export function useStockAlert(product: Pick<B2BProduct, 'id'>) {
  const router = useRouter();
  const { session } = useAuth();
  const { subscribed, save } = useStockAlertMark(product);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    if (!session) { router.push('/login'); return; }
    setBusy(true);
    try {
      if (subscribed) {
        await save(false);
        appAlert('Bildirim kapatıldı', 'Bu ürün stoklara girdiğinde bildirim almayacaksınız.');
        return;
      }
      await save(true);
      // The request is already stored; without permission the message still reaches Bildirimlerim.
      const pushEnabled = await registerB2BPush();
      if (pushEnabled) {
        appAlert('Bildirim açık', 'Ürün stoklarımıza girdiğinde telefonunuza bildirim göndereceğiz.', undefined, 'success');
      } else {
        appAlert('Bildirim açık', 'Ürün stoklarımıza girdiğinde Bildirimlerim ekranında göreceksiniz. Telefonunuza da bildirim gelmesi için bildirim iznini açın.', [
          { text: 'Şimdi değil', style: 'cancel' },
          { text: 'Ayarları Aç', onPress: () => { void Linking.openSettings(); } },
        ]);
      }
    } catch (error) {
      appAlert(subscribed ? 'Bildirim kapatılamadı' : 'Stok bildirimi kaydedilemedi',
        error instanceof Error ? error.message : 'Lütfen tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  }

  return { subscribed, busy, toggle };
}
