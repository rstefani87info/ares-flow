import { isIterable } from "@ares/data-arrays";
import { setAsCallable } from "@ares/data-objects";
import { setProxy, TreeNode } from "@ares/data-structures";

/**
 * Executes an action and routes its result to either the success or failure callback.
 *
 * @param {Function} action Function to execute. It may return either a value or a promise.
 * @param {Function} done Callback invoked with the resolved action result.
 * @param {Function} fail Callback invoked with the thrown error.
 * @returns {Promise<*>} The value returned by `done` or `fail`.
 */
export function tryTo(action, done, fail, consoleManager = console) {
  let ret = null;
  if (done === null) {
    done = (res) => res;
  }
  if (fail === null) {
    fail = (e) => e;
  }
  const failWrap = (e)=> { 
    consoleManager.error(
      `[ERROR] tryTo: error - ${
        action instanceof Function ? action.toString() : action
      }`,
      e,
    );
    ret = fail(e);
  };
  const doneWrap = (res)=> {
    consoleManager.debug(`[DEBUG] tryTo: success - ${action.name}`);
    return done(res);
  };

  try {
    let res = action();
    if (res instanceof Promise) {
      res = res.then(doneWrap).catch(failWrap);
    }
    else {ret = doneWrap(res);}
  } catch (e) {
    ret = failWrap(e);
  }
  return ret;
}

/**
 * Starts `tryTo()` and returns its result, invoking `fail()` again if the returned value is falsy.
 *
 * @param {*} action Action to execute.
 * @param {Function} done Callback invoked when `action` succeeds.
 * @param {Function} fail Callback invoked when `action` fails, and again when the returned value is falsy.
 * @returns {*} The value returned by `tryTo(action, done, fail)`.
 */
async function _handleWhenFailure(ret, action, fail, consoleManager) {
  let result = fail(ret);
  if (result instanceof Promise) {
    result = await result;
  }
  consoleManager.warn(
    `[WARN] tryTo: warning - ${
      action instanceof Function ? action.toString() : action
    }`,
    result,
  );
  return result;
}

async function _handleWhenSuccess(ret, done) {
  let result = done(ret);
  if (result instanceof Promise) {
    result = await result;
  }
  return result;
}

export async function when(
  action,
  done = null,
  fail = null,
  failureCondition = null,
  consoleManager = console,
) {
  if (!(action instanceof Function)) {
    const fixedAction = action;
    action = () => fixedAction;
  }
  failureCondition = failureCondition ?? ((v) => !v);
  done = done ?? ((res) => res);
  fail = fail ?? ((e) => e);

  const ret = await tryTo(action, (res) => res, fail, consoleManager);

  if (failureCondition(ret)) {
    return _handleWhenFailure(ret, action, fail, consoleManager);
  }
  return _handleWhenSuccess(ret, done);
}

/**
 * Executes multiple actions in parallel and routes their results to either the success or failure callback.
 *
 * @param {*} actions Array of actions to execute.
 * @param {Function} done Callback invoked with the resolved action results.
 * @param {Function} fail Callback invoked with the thrown error.
 * @param {*} consoleManager Console manager to use for logging.
 * @returns {*} The value returned by `when(action, done, fail, ...)`.
 */
export function whenAll(
  actions,
  done = null,
  fail = null,
  failureCondition = null,
  consoleManager = console,
) {
  return actions.map((action) =>
    when(action, done, fail, failureCondition, consoleManager),
  );
}

/**
 * Executes `when()` and converts failures into a thrown `Error`.
 *
 * @param {*} action Action to execute.
 * @param {Function} done Callback invoked when `action` succeeds.
 * @param {string} fail Error message used to build the thrown exception.
 * @returns {*} The value returned by `when(action, done, ...)`.
 * @throws {Error} Thrown when `action` fails or when `when()` triggers its failure branch.
 */
export function whenOrException(
  action,
  done = null,
  fail = "actionFailed",
  failureCondition = null,
  consoleManager = console,
) {
  return when(
    action,
    done,
    () => {
      throw new Error(fail);
    },
    failureCondition,
    consoleManager,
  );
}

/**
 * Executes `whenAll()` and converts failures into a thrown `Error`.
 *
 * @param {*} actions Array of actions to execute.
 * @param {Function} done Callback invoked with the resolved action results.
 * @param {string} fail Error message used to build the thrown exception.
 * @returns {*} The value returned by `whenAll(actions, done, fail, ...)`.
 * @throws {Error} Thrown when any of the actions fail or when `whenAll()` triggers its failure branch.
 */
export function whenAllOrException(
  actions,
  done = null,
  fail = "actionFailed",
  failureCondition = null,
  consoleManager = console,
) {
  return whenAll(
    actions,
    done,
    () => {
      throw new Error(fail);
    },
    failureCondition,
    consoleManager,
  );
}

export class FlowNode extends TreeNode {
  static driver = null;
  #context = null;
  #testCases = null;
  constructor(arg1, arg2) {
    let options;
    if (typeof arg1 === 'string' && arg2 && typeof arg2 === 'object') {
      options = { identifier: arg1, ...arg2 };
    } else if (arg1 && typeof arg1 === 'object') {
      options = arg1;
    } else {
      options = {};
    }
    const {
      parent,
      identifier,
      action,
      onAdd,
      onSet,
      onDelete,
      onReset,
      readOnly,
      driver,
      validator,
      description,
      testCases,
      context,
      children
    } = options;
    super({
      identifier,
      wrappedObject: action,
      parent,
      driver,
      readOnly,
      onAdd,
      onSet,
      onDelete,
      onReset,
    });
    this.context = context;
    this.validator = validator;
    this.description = description;
    this.testCases = testCases;
    if (children) {
      this.children = children;
    }

    const proxy = this.generateProxy(new.target);
    if (proxy) {
      return proxy;
    }
  }

  get context(){ return this.#context;}
  set context(c){ this.#context = c ?? this.parent?.context ?? {};}

  get testCases(){ return this.#testCases;}
  set testCases(testCases){
    if (!testCases) {
      this.#testCases = [];
      return;
    }
    if(!isIterable(testCases)) {testCases=[testCases];}
    this.#testCases = Array.from(testCases);
  }

  getStep(path) {
    const pathArray = Array.isArray(path) ? path : String(path).split('.').filter(Boolean);
    let current = this;
    for (const step of pathArray) {
      const child = current.getChildNodeByIdentifier(step);
      if (!child) {
        return undefined;
      }
      current = child;
    }
    return current;
  }

  generateProxy(calledNewTarget) {
    const targetClass = calledNewTarget ?? this?.constructor ?? FlowNode;
    if (targetClass === FlowNode) {
      const callable = setAsCallable(this, ((...params)=>{
        const validatorFn = typeof this.validate === "function"
          ? this.validate
          : (typeof this.validator === "function" ? this.validator : null);
        const validation = validatorFn ? validatorFn.call(this, ...params) : true;
        if(validation){
            const action = this.wrappedObject;
            if (typeof action === "function") {
              return action.call(this, ...params);
            }
            return action ?? true;
        }
        return false;
    }
    ));
      return setProxy(callable, TreeNode.proxySettings());
    }
    return undefined;
  }
}

export async function awaitIfNeeded(value){
    if(value instanceof Promise){
        const res = await value;
        return res;
    }
    return value;
}

export function ifElseCase(evaluator, cases, defaultValueOrFunction = undefined){
    const result = evaluator();
    for(const [caseValue, action] of cases){
        if(typeof caseValue === "function" ){
            return caseValue(result) ? action(result) : undefined;
        }else if(caseValue === result){
            return action(result);
        }
    }
    return typeof defaultValueOrFunction === "function" ? defaultValueOrFunction(result) : defaultValueOrFunction;
}