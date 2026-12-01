import { router } from "expo-router";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { AddTodoForm } from "@/components/add-todo-form";
import { TodoRow } from "@/components/todo-row";
import { useColors } from "@/hooks/use-colors";
import { useTodos } from "@/store/todos-context";
import type { Todo } from "@/types/todo";

function itemsLeftLabel(items: Todo[]): string {
  const left = items.filter((todo) => !todo.done).length;
  if (left === 0) return "All done";
  return left === 1 ? "1 item left" : `${left} items left`;
}

export default function TodosScreen() {
  const colors = useColors();
  const { items, loaded, readFailed, add, toggle, remove } = useTodos();

  if (!loaded) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator testID="todos-loading" />
      </View>
    );
  }

  return (
    <FlatList
      testID="todos-screen"
      data={items}
      keyExtractor={(todo) => todo.id}
      renderItem={({ item }) => (
        <TodoRow
          todo={item}
          onToggle={toggle}
          onRemove={remove}
          onOpen={(id) =>
            router.push({ pathname: "/todo/[id]", params: { id } })
          }
        />
      )}
      ListHeaderComponent={
        <View style={styles.header}>
          {readFailed ? (
            <Text
              testID="todos-read-failed"
              accessibilityRole="alert"
              style={[styles.readFailed, { color: colors.danger }]}
            >
              Your saved items couldn’t be read, so changes won’t be saved.
              Restart the app to try again.
            </Text>
          ) : null}
          <AddTodoForm onAdd={add} />
        </View>
      }
      ListFooterComponent={
        items.length > 0 ? (
          <Text
            testID="todos-left"
            style={[styles.left, { color: colors.muted }]}
          >
            {itemsLeftLabel(items)}
          </Text>
        ) : undefined
      }
      ListEmptyComponent={
        <Text
          testID="todos-empty"
          style={[styles.empty, { color: colors.muted }]}
        >
          Nothing to do yet. Add an item above.
        </Text>
      }
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.list}
      style={{ backgroundColor: colors.background }}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 8 },
  header: { gap: 12 },
  readFailed: { fontSize: 15 },
  empty: { fontSize: 15, textAlign: "center", marginTop: 24 },
  left: { fontSize: 13, textAlign: "center", marginTop: 8 },
});
