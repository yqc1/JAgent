package dev.jagent.team.review;

import dev.jagent.core.*;
import dev.jagent.team.board.*;

import java.io.IOException;
import java.time.Duration;
import java.util.*;

/**
 * A single, authorized set of read-only reviews with an independent board store. Hosts must
 * choose the scope, keep it stable across requests and close it on logout/eviction.
 */
public final class ReviewWorkspace implements AutoCloseable {
    private final BoardService boards;
    private final Map<String,Board.Binding> records = new LinkedHashMap<>();

    public ReviewWorkspace(BoardStore store, ReviewFlow... flows) throws IOException {
        var library = new ReviewLibrary(flows);
        for (var flow : flows) records.put(flow.preset().id(),flow.preset().binding());
        boards = new BoardService(library, store, (name,worker,input,assignment) -> {
            var l = Limits.defaults();
            var timeout = Duration.ofMinutes(assignment.deadline());
            var limit = new Limits(l.modelCalls(),Math.min(assignment.maxCalls(),l.toolCalls()),l.depth(),
                    l.parallelModels(),l.tokens(),l.toolResultChars(),timeout.compareTo(l.timeout())<0?timeout:l.timeout());
            return worker.start(input,RunOptions.defaults().withPolicy(Policy.readOnly()).withLimits(limit));
        });
    }

    public BoardService boards() { return boards; }

    public boolean contains(String preset, Board.Binding binding) {
        return binding != null && binding.equals(records.get(preset));
    }

    public BoardService.View view(String id) {
        var view = boards.get(Names.check(id));
        if (!contains(view.board().preset, view.board().binding)) throw new NoSuchElementException();
        return view;
    }

    @Override public void close() { boards.close(); }
}
