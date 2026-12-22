// Campaign values are the same for every recipient, so these texts must not contain a customer name.
const footer="Çalışkan B2B | Toptan Ticaret",buttonUrl="https://b2b.ecalisgan.com";
const optOut="Kampanya mesajlarını almak istemiyorsanız İPTAL yazabilirsiniz.";
export const TEMPLATE_PRESETS=[
  {label:"Yeni gelen ürünler",name:"caliskan_b2b_yeni_gelen_urun_v1",category:"MARKETING",form:{
    header:"Yeni Ürünler Geldi!",
    body:"Değerli iş ortağımız,\n\nStoklarımıza yeni ürünler eklendi:\n\n{{1}}\n\nSize özel toptan fiyatları görmek ve sipariş vermek için B2B platformumuzu ziyaret edebilirsiniz.\n\n"+optOut,
    footer,buttonText:"Ürünleri incele",buttonUrl,examples:["Çelik çaydanlık seti ve LED ampul çeşitleri"]}},
  {label:"Kampanya",name:"caliskan_b2b_kampanya_v1",category:"MARKETING",form:{
    header:"Size Özel Kampanya",
    body:"Değerli iş ortağımız,\n\nÇalışkan B2B'de yeni kampanyamız başladı:\n\n{{1}}\n\nSon geçerlilik tarihi: {{2}}. Kampanya stoklarla sınırlıdır.\n\n"+optOut,
    footer,buttonText:"Kampanyayı gör",buttonUrl,examples:["Züccaciye ürünlerinde %15 indirim","31 Ocak 2027"]}},
];
