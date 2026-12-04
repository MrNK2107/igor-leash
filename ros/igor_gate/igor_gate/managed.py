"""Lifecycle plumbing shared by leash_gate and igor_executor (igor-amr requirement 8.1).

`Managed` is an rclpy lifecycle node that builds its publishers, subscriptions and timers in
`on_configure` (through `build`), acts only while `active`, and destroys exactly what `build`
created in `on_cleanup`, so configure -> cleanup -> configure never doubles a subscription.
igor_monitor keeps its own copy (igor_monitor/managed.py): it imports nothing from the gate.
"""

from __future__ import annotations

from rcl_interfaces.msg import ParameterDescriptor
from rclpy.lifecycle import Node as LifecycleNode
from rclpy.lifecycle import State, TransitionCallbackReturn

READ_ONLY = ParameterDescriptor(read_only=True)


class Managed(LifecycleNode):
    def __init__(self, name: str) -> None:
        super().__init__(name)
        self.acting = False  # True only in the lifecycle state 'active'
        self._owned: list = []

    def build(self) -> None:
        raise NotImplementedError

    def teardown(self) -> None:
        """Called on cleanup and shutdown, after the entities are destroyed."""

    def stop_all(self) -> None:
        """Called before the node stops acting (deactivate, shutdown)."""

    def _entities(self) -> set:
        return {*self.publishers, *self.subscriptions, *self.timers, *self.clients}

    def on_configure(self, state: State) -> TransitionCallbackReturn:
        before = self._entities()
        try:
            self.build()
        except Exception as exc:  # noqa: BLE001 - any failure here is a refusal to configure
            self.get_logger().error(f'{self.get_name()}: configure failed: {exc}')
            self._owned = [e for e in self._entities() if e not in before]
            self._destroy()
            return TransitionCallbackReturn.FAILURE
        self._owned = [e for e in self._entities() if e not in before]
        return super().on_configure(state)

    def on_activate(self, state: State) -> TransitionCallbackReturn:
        self.acting = True
        self.get_logger().info(f'{self.get_name()}: active')
        return super().on_activate(state)

    def on_deactivate(self, state: State) -> TransitionCallbackReturn:
        self.stop_all()
        self.acting = False
        self.get_logger().info(f'{self.get_name()}: inactive')
        return super().on_deactivate(state)

    def on_cleanup(self, state: State) -> TransitionCallbackReturn:
        self.acting = False
        self._destroy()
        self.teardown()
        return super().on_cleanup(state)

    def on_shutdown(self, state: State) -> TransitionCallbackReturn:
        if self.acting:
            self.stop_all()
        self.acting = False
        self._destroy()
        self.teardown()
        return super().on_shutdown(state)

    def _destroy(self) -> None:
        for e in self._owned:
            if e in self.timers:
                self.destroy_timer(e)
            elif e in self.subscriptions:
                self.destroy_subscription(e)
            elif e in self.publishers:
                self.destroy_publisher(e)
            elif e in self.clients:
                self.destroy_client(e)
        self._owned = []
