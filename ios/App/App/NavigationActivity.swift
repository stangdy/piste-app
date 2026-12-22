import ActivityKit
import Foundation

/// What the lock screen and Dynamic Island show while navigating. Shared by the app and its widgets.
@available(iOS 16.1, *)
public struct NavigationActivity: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /// Which way: straight, left, right, lift or arrived.
        public var way: String
        /// How far to the next turn, such as "In 120 m".
        public var far: String
        /// What to do there, such as "Left onto Plan Bois".
        public var now: String
        /// After that, such as "Then Grand Plan".
        public var next: String
        /// When they'll arrive, by the resort's clocks, such as "11:42".
        public var arrival: String
        /// Minutes left.
        public var minutes: Int
    }

    /// Where they are going.
    public var destination: String
}
