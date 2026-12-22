const fs = require("node:fs");
const path = require("node:path");
const {withXcodeProject} = require("expo/config-plugins");

// Keep Expo's generated bundle ID, entitlements and target membership. Replace
// only its generated renderer, after the dangerous mod has generated sources.
module.exports = function withNativePendingWidget(config) {
  return withXcodeProject(config, config => {
    if (config.modRequest.introspect) return config;
    const target = path.join(config.modRequest.platformProjectRoot,"ExpoWidgetsTarget","PendingApplicationsWidget.swift");
    const source = path.join(config.modRequest.projectRoot,"widgets","native","PendingApplicationsWidget.swift");
    if (!fs.existsSync(target)) throw new Error("Business widget target was not generated");
    fs.copyFileSync(source,target);
    return config;
  });
};
