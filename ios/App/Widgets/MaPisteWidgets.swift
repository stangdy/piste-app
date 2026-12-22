import ActivityKit
import SwiftUI
import WidgetKit

/// The Ma Piste blue, as in the app.
private let brand = Color(red: 0x1d / 255, green: 0x5f / 255, blue: 0xa8 / 255)

/// Each way, as one of the phone's own symbols.
private func symbol(_ way: String) -> String {
    switch way {
    case "left": return "arrow.turn.up.left"
    case "right": return "arrow.turn.up.right"
    case "lift": return "cablecar.fill"
    case "arrived": return "flag.checkered"
    default: return "arrow.up"
    }
}

@main
struct MaPisteWidgets: WidgetBundle {
    var body: some Widget {
        NavigationLiveActivity()
    }
}

struct NavigationLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: NavigationActivity.self) { context in
            LockScreenView(state: context.state, destination: context.attributes.destination)
                .activityBackgroundTint(brand)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: symbol(context.state.way))
                        .font(.system(size: 34, weight: .bold))
                        .foregroundStyle(.white)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 0) {
                        Text(context.state.arrival).font(.headline).monospacedDigit()
                        Text("\(context.state.minutes) min").font(.caption).foregroundStyle(.secondary)
                    }
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.state.far).font(.subheadline).foregroundStyle(.secondary)
                        Text(context.state.now).font(.headline).lineLimit(2)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.next).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                }
            } compactLeading: {
                Image(systemName: symbol(context.state.way)).foregroundStyle(brand.opacity(0.9)).bold()
            } compactTrailing: {
                Text(context.state.far).font(.caption).monospacedDigit().lineLimit(1)
            } minimal: {
                Image(systemName: symbol(context.state.way)).bold()
            }
            .keylineTint(brand)
        }
    }
}

/// Big and plain, to read at a glance with gloves on.
struct LockScreenView: View {
    let state: NavigationActivity.ContentState
    let destination: String

    var body: some View {
        HStack(alignment: .center, spacing: 16) {
            Image(systemName: symbol(state.way))
                .font(.system(size: 44, weight: .bold))
                .frame(width: 56)
            VStack(alignment: .leading, spacing: 2) {
                Text(state.far).font(.title3.weight(.semibold)).monospacedDigit()
                Text(state.now).font(.headline).lineLimit(2)
                Text(state.next).font(.subheadline).opacity(0.8).lineLimit(1)
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 2) {
                Text(state.arrival).font(.title3.weight(.semibold)).monospacedDigit()
                Text("\(state.minutes) min").font(.subheadline).opacity(0.8)
            }
        }
        .foregroundStyle(.white)
        .padding(16)
    }
}
