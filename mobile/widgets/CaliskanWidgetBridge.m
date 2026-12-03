#import <React/RCTBridgeModule.h>
@interface RCT_EXTERN_MODULE(CaliskanWidgetBridge, NSObject)
RCT_EXTERN_METHOD(setSummary:(NSString *)json resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(clearSummary:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
@end
