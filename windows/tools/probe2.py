import faulthandler, os, sys, threading
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
faulthandler.dump_traceback_later(14, repeat=True, file=sys.stderr)
threading.Timer(20, lambda: os._exit(0)).start()
import main
main.main()
