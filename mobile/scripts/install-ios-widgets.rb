# frozen_string_literal: true
# Run AFTER Expo prebuild, BEFORE CocoaPods and Xcode signing on macOS.
require 'xcodeproj'
require 'fileutils'
require 'json'
root = File.expand_path('..', __dir__)
ios = File.join(root, 'ios')
projects = Dir.glob(File.join(ios, '*.xcodeproj'))
abort 'Expected exactly one Expo iOS project' unless projects.size == 1
project = Xcodeproj::Project.open(projects.first)
host = project.targets.find { |t| t.product_type == 'com.apple.product-type.application' }
abort 'Missing host application target' unless host
app = JSON.parse(File.read(File.join(root, 'app.json'))).fetch('expo')
abort 'Unexpected iOS bundle' unless app.dig('ios','bundleIdentifier') == 'com.caliskangroup.rma'
name = 'CaliskanHomeWidgets'
group_id = 'group.com.caliskangroup.rma.widgets'
bundle = 'com.caliskangroup.rma.widgets'
abort 'Widget target already exists; run after a clean prebuild' if project.targets.any? { |t| t.name == name }
dir = File.join(ios, name)
FileUtils.mkdir_p(dir)
%w[CaliskanWidgets.swift Info.plist CaliskanWidgetBridge.swift CaliskanWidgetBridge.m].each do |file|
  FileUtils.cp(File.join(root, 'widgets', file), File.join(dir, file))
end
group = project.main_group.new_group(name, name)
widget_file = group.new_file('CaliskanWidgets.swift')
group.new_file('Info.plist')
bridge_swift = group.new_file('CaliskanWidgetBridge.swift')
bridge_objc = group.new_file('CaliskanWidgetBridge.m')
target = project.new_target(:app_extension, name, :ios, '15.1')
target.add_file_references([widget_file])
host.add_file_references([bridge_swift, bridge_objc])
# Extension is an embedded app product, not an independent installation.
host.add_dependency(target)
embed = host.copy_files_build_phases.find { |p| p.dst_subfolder_spec.to_s == '13' }
unless embed
  embed = host.new_copy_files_build_phase('Embed App Extensions')
  embed.dst_subfolder_spec = '13'
  embed.dst_path = ''
end
build_file = embed.add_file_reference(target.product_reference, true)
build_file.settings = { 'ATTRIBUTES' => ['CodeSignOnCopy', 'RemoveHeadersOnCopy'] }
entitlement_key = 'com.apple.security.application-groups'
extension_entitlements = File.join(name, name + '.entitlements')
Xcodeproj::Plist.write_to_path({ entitlement_key => [group_id] }, File.join(ios, extension_entitlements))
group.new_file(name + '.entitlements')
# Preserve every existing host entitlement; never replace the host's file.
host.build_configurations.each do |config|
  settings = config.build_settings
  relative = settings['CODE_SIGN_ENTITLEMENTS'].to_s
  relative = relative.sub(/\A\$\((SRCROOT|PROJECT_DIR)\)\//, '')
  if relative.empty?
    relative = File.join(name, 'HostWidget.entitlements')
    settings['CODE_SIGN_ENTITLEMENTS'] = relative
  end
  full = File.expand_path(relative, ios)
  abort 'Host entitlements outside iOS project' unless full.start_with?(ios + '/')
  existing = File.exist?(full) ? Xcodeproj::Plist.read_from_path(full) : {}
  existing[entitlement_key] = (Array(existing[entitlement_key]) + [group_id]).uniq
  FileUtils.mkdir_p(File.dirname(full))
  Xcodeproj::Plist.write_to_path(existing, full)
end
target.build_configurations.each do |config|
  settings = config.build_settings
  settings.merge!({
    'PRODUCT_BUNDLE_IDENTIFIER' => bundle,
    'INFOPLIST_FILE' => name + '/Info.plist',
    'GENERATE_INFOPLIST_FILE' => 'NO',
    'CODE_SIGN_ENTITLEMENTS' => extension_entitlements,
    'MARKETING_VERSION' => app.fetch('version'),
    'CURRENT_PROJECT_VERSION' => app.fetch('ios').fetch('buildNumber'),
    'SWIFT_VERSION' => '5.0',
    'APPLICATION_EXTENSION_API_ONLY' => 'YES',
    'SKIP_INSTALL' => 'YES',
    'TARGETED_DEVICE_FAMILY' => '1',
    'IPHONEOS_DEPLOYMENT_TARGET' => '15.1',
    'LD_RUNPATH_SEARCH_PATHS' => ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  })
  host_settings = host.build_configurations.find { |c| c.name == config.name }&.build_settings || {}
  settings['DEVELOPMENT_TEAM'] = host_settings['DEVELOPMENT_TEAM'] if host_settings['DEVELOPMENT_TEAM']
end
attrs = project.root_object.attributes['TargetAttributes'] ||= {}
[host,target].each do |t|
  info = attrs[t.uuid] ||= {}
  caps = info['SystemCapabilities'] ||= {}
  caps['com.apple.ApplicationGroups.iOS'] = { 'enabled' => 1 }
end
project.save
puts '[widgets] Four WidgetKit widgets embedded; host and extension App Group entitlements configured.'
